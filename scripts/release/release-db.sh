#!/usr/bin/env bash
# Runs INSIDE public.ecr.aws/supabase/postgres:17.12.0.000 (pinned by image ID
# in Invoke-ProdRelease.ps1). Never run it directly against production.
#
#   release-db.sh precheck   read-only: state + data fingerprint      -> /work/pre_*
#   release-db.sh apply      the bundle (/bundle/release.sql), then the
#                            read-only post checks                     -> /work/apply.log, /work/post_*
#   release-db.sh postcheck  read-only: state + fingerprint + audit    -> /work/post_*
#
# Connection: PG* environment variables only (nothing secret on a command line,
# in a file or in the output). Read-only steps run inside an explicit
# BEGIN TRANSACTION READ ONLY, because the Supabase pooler drops PGOPTIONS.
# The output contains counts, md5 fingerprints, definitions and verdicts only.
set -euo pipefail
MODE="${1:?mode: precheck | apply | postcheck}"
: "${PGHOST:?}" "${PGUSER:?}" "${PGPASSWORD:?}"
export PGDATABASE="${PGDATABASE:-postgres}" PGPORT="${PGPORT:-5432}" PGCONNECT_TIMEOUT=15 PGAPPNAME=anandayoga-release
SQL=/sql; W=/work
for f in prod_state_check.sql prod_data_fingerprint.sql release_privilege_audit.sql; do [ -r "$SQL/$f" ] || { echo "ABORT: $SQL/$f missing"; exit 1; }; done

# ---- connection guard (TLS on THIS client connection; target identity)
local_host=false
case "$PGHOST" in ayv_db|supabase_db_*|127.0.0.1|localhost) local_host=true ;; esac
tls=$(psql -X -A -t -v ON_ERROR_STOP=1 -c '\conninfo' | grep -oE 'SSL connection \(protocol: TLSv1\.[23]' || true)
if [ "$local_host" = false ]; then
  case "${PGSSLMODE:-}" in verify-full|verify-ca|require) ;; *) echo "ABORT: PGSSLMODE must be verify-full/verify-ca/require"; exit 3 ;; esac
  [ -n "$tls" ] || { echo "ABORT: client connection is not TLS 1.2+"; exit 3; }
fi
ro() { psql -X -q -v ON_ERROR_STOP=1 --csv -c 'begin transaction read only' -f "$1" -c 'rollback'; }
info=$(psql -X -A -t -F '|' -v ON_ERROR_STOP=1 -c 'begin transaction read only' \
  -c "select current_setting('server_version'), current_user, (select count(*) from pg_tables where schemaname = 'public'),
             to_regnamespace('zz_restore_copy') is not null" -c 'rollback' | grep '|')
IFS='|' read -r ver who ntab marker <<< "$info"
echo "connected: server_version=$ver user=${who%%.*} public_tables=$ntab tls=$([ -n "$tls" ] && echo yes || echo no) sslmode=${PGSSLMODE:-prefer} restore_copy_marker=$marker"

snapshot() { # $1 = prefix
  ro "$SQL/prod_state_check.sql" > "$W/$1_state.csv"
  ro "$SQL/prod_data_fingerprint.sql" > "$W/$1_fingerprint.csv"
  echo "saved $1_state.csv ($(wc -l < "$W/$1_state.csv") lines), $1_fingerprint.csv ($(($(wc -l < "$W/$1_fingerprint.csv") - 1)) datasets)"
}

case "$MODE" in
  precheck)
    snapshot pre ;;
  apply)
    [ -r /bundle/release.sql ] || { echo "ABORT: /bundle/release.sql missing"; exit 1; }
    head -1 /bundle/release.sql | grep -q '^-- PRODUCTION release bundle' || { echo "ABORT: not the production bundle"; exit 1; }
    [ ! -e "$W/apply.log" ] || { echo "ABORT: $W/apply.log exists (never re-use an output folder)"; exit 1; }
    echo "== applying bundle (one transaction; any error rolls everything back)"
    start=${EPOCHREALTIME/./}
    set +e
    psql -X -v ON_ERROR_STOP=1 -f /bundle/release.sql > "$W/apply.log" 2>&1
    rc=$?
    set -e
    echo "bundle exit=$rc elapsed=$(( (${EPOCHREALTIME/./} - start) / 1000 ))ms"
    grep -E 'data protection OK|RELEASE ABORTED|ERROR|FATAL|^COMMIT|^ROLLBACK|lock timeout|canceling statement' "$W/apply.log" | cut -c1-200 || true
    if [ "$rc" -ne 0 ]; then echo "APPLY FAILED - the transaction was rolled back; nothing changed. Post checks follow for evidence."; fi
    snapshot post
    ro "$SQL/release_privilege_audit.sql" > "$W/post_audit.csv"
    echo "privilege audit: $(sed -n 2p "$W/post_audit.csv" | cut -d, -f2,3)"
    exit "$rc" ;;
  postcheck)
    snapshot post
    ro "$SQL/release_privilege_audit.sql" > "$W/post_audit.csv"
    echo "privilege audit: $(sed -n 2p "$W/post_audit.csv" | cut -d, -f2,3)" ;;
  *) echo "unknown mode $MODE"; exit 2 ;;
esac
