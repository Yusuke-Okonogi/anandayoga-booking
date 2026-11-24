-- READ-ONLY: can anything in this database reach the outside world on its own?
-- Run on PRODUCTION before "Restore to new project", and again on the
-- restored project right after the restore. ONE SELECT statement (SQL Editor
-- friendly). Never prints job commands, URLs, secrets or connection strings:
-- only names, schedules, counts and booleans.
--
-- Pass condition for a side-effect-free restore: every row in the "verdict"
-- column says OK (INFO rows are informational).
with
ext as (select extname, extversion, extnamespace::regnamespace::text as schema from pg_extension),
user_fn as (
  select p.oid, p.pronamespace::regnamespace::text as schema, p.proname
  from pg_proc p
  where p.pronamespace::regnamespace::text not in ('pg_catalog', 'information_schema', 'net', 'cron', 'extensions', 'graphql',
        'graphql_public', 'pgsodium', 'pgsodium_masks', 'vault', 'realtime', 'storage', 'supabase_functions', 'pgbouncer', 'auth', 'pgmq')
    and p.prolang not in (select oid from pg_language where lanname in ('c', 'internal')) -- sql / plpgsql bodies only
    and coalesce(p.prosrc, '') ~* '(net\.http_|http_(get|post|put|delete)|supabase_functions\.http_request|dblink|pg_net|extensions\.http)'
),
hook_trg as (
  select t.tgrelid::regclass::text as on_table, t.tgname, f.pronamespace::regnamespace::text || '.' || f.proname as fn
  from pg_trigger t join pg_proc f on f.oid = t.tgfoid
  where not t.tgisinternal
    and (f.pronamespace::regnamespace::text in ('supabase_functions', 'net')
         or coalesce(f.prosrc, '') ~* '(net\.http_|http_(get|post)|supabase_functions\.http_request|dblink)')
)
select item, verdict, detail from (
  select 1 as ord, 'extensions installed' as item, 'INFO' as verdict,
         (select string_agg(extname || ' ' || extversion || ' @' || schema, ', ' order by extname) from ext) as detail
  union all
  select 2, 'pg_cron jobs',
         case when to_regclass('cron.job') is null then 'OK'
              when (xpath('/row/n/text()', query_to_xml('select count(*) as n from cron.job where active', false, true, '')))[1]::text = '0' then 'OK'
              else 'REVIEW' end,
         case when to_regclass('cron.job') is null then 'pg_cron not installed'
              else (xpath('/row/v/text()', query_to_xml(
                'select coalesce(string_agg(jobid || '' '' || coalesce(jobname, ''-'') || '' ['' || schedule || ''] active='' || active
                   || '' http='' || (command ~* ''(net\.http_|http_(get|post)|supabase_functions|dblink)''), ''; '' order by jobid), ''no jobs'') as v from cron.job',
                false, true, '')))[1]::text end
  union all
  select 3, 'pg_net queue (pending outbound requests)',
         case when to_regclass('net.http_request_queue') is null then 'OK'
              when (xpath('/row/n/text()', query_to_xml('select count(*) as n from net.http_request_queue', false, true, '')))[1]::text = '0' then 'OK'
              else 'REVIEW' end,
         case when to_regclass('net.http_request_queue') is null then 'pg_net not installed'
              else 'pending=' || (xpath('/row/n/text()', query_to_xml('select count(*) as n from net.http_request_queue', false, true, '')))[1]::text end
  union all
  select 4, 'Database Webhooks (supabase_functions.hooks)',
         case when to_regclass('supabase_functions.hooks') is null then 'OK'
              when (xpath('/row/n/text()', query_to_xml('select count(*) as n from supabase_functions.hooks', false, true, '')))[1]::text = '0' then 'OK'
              else 'REVIEW' end,
         case when to_regclass('supabase_functions.hooks') is null then 'not initialised'
              else 'hook history rows=' || (xpath('/row/n/text()', query_to_xml('select count(*) as n from supabase_functions.hooks', false, true, '')))[1]::text end
  union all
  select 5, 'triggers calling HTTP / webhooks (any schema)', case when count(*) = 0 then 'OK' else 'REVIEW' end,
         coalesce(string_agg(on_table || ' ' || tgname || ' -> ' || fn, '; '), 'none')
  from hook_trg
  union all
  select 6, 'functions whose body calls HTTP / dblink', case when count(*) = 0 then 'OK' else 'REVIEW' end,
         coalesce(string_agg(schema || '.' || proname, ', '), 'none')
  from user_fn
  union all
  select 7, 'foreign servers (FDW / Wrappers)', case when count(*) = 0 then 'OK' else 'REVIEW' end,
         coalesce(string_agg(s.srvname || ' via ' || w.fdwname, ', '), 'none')
  from pg_foreign_server s join pg_foreign_data_wrapper w on w.oid = s.srvfdw
  union all
  select 8, 'logical replication subscriptions', case when count(*) = 0 then 'OK' else 'REVIEW' end, count(*)::text
  from pg_subscription
  union all
  select 9, 'event triggers (Supabase internal ones are expected)', 'INFO',
         coalesce(string_agg(evtname || ' (' || evtevent || ', enabled=' || evtenabled::text || ')', ', ' order by evtname), 'none')
  from pg_event_trigger
  union all
  select 10, 'Vault secrets (count only)', 'INFO',
         case when to_regclass('vault.secrets') is null then 'vault not installed'
              else (xpath('/row/n/text()', query_to_xml('select count(*) as n from vault.secrets', false, true, '')))[1]::text end
  union all
  select 12, 'Realtime: tables published (row changes can stream to clients under RLS)', case when count(*) = 0 then 'OK' else 'REVIEW' end,
         coalesce(string_agg(pubname || ': ' || schemaname || '.' || tablename, ', '), 'none')
  from pg_publication_tables where schemaname in ('public', 'auth')
  union all
  select 11, 'background workers / extensions that act on their own', case when count(*) = 0 then 'OK' else 'REVIEW' end,
         coalesce(string_agg(extname, ', '), 'none')
  from ext where extname in ('pg_cron', 'pg_net', 'http', 'dblink', 'postgres_fdw', 'wrappers', 'pgmq', 'pg_partman')
) s
order by ord;
