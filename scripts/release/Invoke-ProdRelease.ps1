<#
  Production DB release tool (run by the owner in PowerShell 7).
  Procedure and acceptance criteria: docs/production-release-procedure.md

    -Mode Precheck   read-only. State + data fingerprint, evaluated against the pre-release criteria.
    -Mode Apply      precheck -> criteria -> typed confirmation -> bundle (one transaction) -> post checks.
                     Requires -ExpectedBundleSha256 (the reviewed 64-hex value).
    -Mode Postcheck  read-only. State + fingerprint + privilege audit; -BaselineDir = folder with pre_fingerprint.csv.

  Safety properties
  * No secret on any command line: the password is read with Read-Host -AsSecureString into this
    process's environment only, and `docker run -e PGPASSWORD` passes the variable NAME only.
  * Pinned image (by ID); repository SQL and scripts are mounted read-only.
  * Read-only modes run every query inside BEGIN TRANSACTION READ ONLY.
  * TLS required (verify-full with the Supabase CA when present).
  * The bundle refuses to run on a partially applied DB or on a restored test copy, rolls back on any
    error, and checks data protection (counts + md5) before COMMIT.
  * Every run writes to a NEW owner-only folder outside the repository; nothing is overwritten.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('Precheck', 'Apply', 'Postcheck')][string]$Mode,
  [string]$ExpectedBundleSha256 = '',
  [string]$BaselineDir = '',
  [string]$RepoDir = 'C:\dev\anandayoga-app',
  [string]$BaseDir = 'C:\Users\okono\anandayoga-verify',
  [string]$CaCert = 'C:\Users\okono\anandayoga-verify\certs\prod-ca-2021.crt',
  [string]$Network = 'bridge',   # tests only: ayv_internal
  [string]$TestHost = ''         # tests only: a LOCAL container name, never production
)
$ErrorActionPreference = 'Stop'
$Image   = 'public.ecr.aws/supabase/postgres:17.12.0.000'
$ImageId = 'sha256:8630950b489ecc70563300180287a98c192a4a48f5ae00b4febdaeea1abe85de'
$names   = 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE', 'PGPASSWORD', 'PGSSLMODE', 'PGSSLROOTCERT'
$SqlDir  = Join-Path $RepoDir 'supabase\verification'
$ToolDir = Join-Path $RepoDir 'scripts\release'
$Eval    = Join-Path $ToolDir 'evaluate-release.mjs'

function Get-Sha([string]$p) { (Get-FileHash $p -Algorithm SHA256).Hash.ToLower() }

# ---- preconditions (no network, no secrets) ----
if ((docker image inspect $Image --format '{{.Id}}') -ne $ImageId) { throw "image ID mismatch for $Image" }
if ($Mode -eq 'Apply' -and $ExpectedBundleSha256 -notmatch '^[0-9a-f]{64}$') { throw 'Apply needs -ExpectedBundleSha256 <64 lowercase hex> (the reviewed value)' }
if ($Mode -eq 'Postcheck' -and -not (Test-Path (Join-Path $BaselineDir 'pre_fingerprint.csv'))) { throw 'Postcheck needs -BaselineDir <folder containing pre_fingerprint.csv>' }
if ($BaseDir -like "$env:OneDrive*") { throw "$BaseDir is inside OneDrive" }
$acl = (Get-Acl $BaseDir).Access | ForEach-Object { $_.IdentityReference.Value } | Sort-Object -Unique
if (@($acl).Count -ne 1 -or $acl -notlike "*\$env:USERNAME") { throw "ACL of $BaseDir is not owner-only: $($acl -join ', ')" }
$Out = Join-Path $BaseDir ("release\{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $Mode.ToLower())
New-Item -ItemType Directory -Path $Out | Out-Null   # inherits the owner-only ACL; fails if it exists

Write-Host 'tool / SQL hashes (compare with the procedure document):'
foreach ($f in @("$ToolDir\release-db.sh", $Eval, "$SqlDir\prod_state_check.sql", "$SqlDir\prod_data_fingerprint.sql", "$SqlDir\release_privilege_audit.sql")) {
  '  {0}  {1}' -f (Get-Sha $f).Substring(0, 16), (Split-Path $f -Leaf)
}
$bundle = $null
if ($Mode -eq 'Apply') {
  $bundle = Join-Path $Out 'release.sql'
  # node writes the exact bytes itself (a PowerShell pipeline would re-encode line endings)
  node (Join-Path $RepoDir 'scripts\build-migration-bundle.mjs') "--out=$bundle"
  if ($LASTEXITCODE -ne 0) { throw 'bundle build failed' }
  $actual = Get-Sha $bundle
  Write-Host "bundle sha256: $actual"
  if ($actual -ne $ExpectedBundleSha256) { throw "bundle sha256 does not match the reviewed value - STOP (nothing was sent to the database)" }
}
Write-Host "output folder: $Out"

function Invoke-Db([string]$dbMode) {
  $mounts = @('-v', "${SqlDir}:/sql:ro", '-v', "${ToolDir}:/tools:ro", '-v', "${Out}:/work")
  if ($bundle) { $mounts += @('-v', "${bundle}:/bundle/release.sql:ro") }
  if ($env:PGSSLROOTCERT) { $mounts += @('-v', "${CaCert}:/certs/ca.crt:ro") }
  $envArgs = $names | ForEach-Object { '-e', $_ }   # names only; values come from this process
  docker run --rm --network $Network --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges `
    @envArgs @mounts --entrypoint bash $ImageId /tools/release-db.sh $dbMode | Out-Host
  return [int]$LASTEXITCODE
}

try {
  if ($TestHost) {
    if ($TestHost -notmatch '^(ayv_db|supabase_db_[A-Za-z0-9_-]+)$') { throw 'TestHost must be a local container' }
    $env:PGHOST = $TestHost; $env:PGPORT = '5432'; $env:PGUSER = 'postgres'; $env:PGSSLMODE = 'disable'
    if (-not $env:PGPASSWORD) { throw 'test mode expects PGPASSWORD in the environment' }
    $ref = 'local-test'
  } else {
    Write-Host "`nDashboard -> Connect -> Session pooler -> 'View parameters' (host / port / user):"
    $env:PGHOST = Read-Host 'host (aws-...pooler.supabase.com)'
    $env:PGPORT = Read-Host 'port (5432 = session mode)'
    $env:PGUSER = Read-Host 'user (postgres.<project-ref>)'
    if ($env:PGHOST -notmatch '\.supabase\.(com|co)$') { throw 'host does not look like a Supabase host' }
    if ($env:PGPORT -ne '5432') { throw 'use the session pooler port 5432' }
    if ($env:PGUSER -notmatch '^postgres\.([a-z0-9]{20})$') { throw 'user must be postgres.<20-char project ref>' }
    $ref = $Matches[1]
    if (Test-Path $CaCert) { $env:PGSSLMODE = 'verify-full'; $env:PGSSLROOTCERT = '/certs/ca.crt' }
    else { $env:PGSSLMODE = 'require'; Write-Warning "CA certificate not found ($CaCert): TLS enforced, server certificate NOT verified" }
    $sec = Read-Host 'database password (input hidden)' -AsSecureString
    $env:PGPASSWORD = [System.Net.NetworkCredential]::new('', $sec).Password
    $sec.Dispose(); Remove-Variable sec
  }
  $env:PGDATABASE = 'postgres'

  switch ($Mode) {
    'Precheck' {
      if ((Invoke-Db 'precheck') -ne 0) { throw 'precheck failed (see above)' }
      node $Eval pre (Join-Path $Out 'pre_state.csv')
      if ($LASTEXITCODE -ne 0) { throw 'pre-release criteria NOT met - do not apply' }
    }
    'Apply' {
      Write-Host "`n== 1/3 precheck (read-only)"
      if ((Invoke-Db 'precheck') -ne 0) { throw 'precheck failed (see above); nothing was applied' }
      node $Eval pre (Join-Path $Out 'pre_state.csv')
      if ($LASTEXITCODE -ne 0) { throw 'pre-release criteria NOT met; nothing was applied' }
      Write-Host "`n== 2/3 confirmation"
      Write-Host "Booking intake stopped, staff informed, Google Calendar sync paused? (docs/production-release-procedure.md section 3)"
      $answer = Read-Host "type  APPLY $ref  to apply the bundle (anything else cancels)"
      if ($answer -cne "APPLY $ref") { throw 'cancelled by operator; nothing was applied' }
      Write-Host "`n== 3/3 apply + post checks"
      $rc = Invoke-Db 'apply'
      node $Eval post (Join-Path $Out 'post_state.csv') (Join-Path $Out 'pre_fingerprint.csv') (Join-Path $Out 'post_fingerprint.csv') (Join-Path $Out 'post_audit.csv')
      $evalRc = $LASTEXITCODE
      if ($rc -ne 0) { throw "bundle exit ${rc}: rolled back, nothing changed. Keep $Out and review before retrying." }
      if ($evalRc -ne 0) { throw "APPLIED, but post criteria FAILED - follow section 5 (abnormal cases) of the procedure. Evidence: $Out" }
      Write-Host "`nRELEASE APPLIED AND VERIFIED. Evidence: $Out"
    }
    'Postcheck' {
      if ((Invoke-Db 'postcheck') -ne 0) { throw 'postcheck failed (see above)' }
      node $Eval post (Join-Path $Out 'post_state.csv') (Join-Path $BaselineDir 'pre_fingerprint.csv') (Join-Path $Out 'post_fingerprint.csv') (Join-Path $Out 'post_audit.csv')
      if ($LASTEXITCODE -ne 0) { throw 'post criteria FAILED' }
    }
  }
}
finally {
  foreach ($n in $names) { Remove-Item "Env:$n" -ErrorAction SilentlyContinue }
  [GC]::Collect()
  Write-Host "`n(connection variables removed from this session)"
}
