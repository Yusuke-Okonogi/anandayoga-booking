-- READ-ONLY assertions to run after applying the migration in staging.
-- Any returned row identifies an unsafe or missing configuration.
begin transaction read only;

-- Expected: zero rows.
select table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'reservations', 'user_tickets')
  and grantee = 'anon';

-- Expected: zero rows.
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'reservations', 'user_tickets')
  and not c.relrowsecurity;

-- Expected: exactly six rows with the names below.
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and policyname like 'phase0_%'
order by tablename, policyname;

-- Expected: authenticated=true, anon=false.
select has_function_privilege('authenticated', 'public.is_admin()', 'EXECUTE') as authenticated,
       has_function_privilege('anon', 'public.is_admin()', 'EXECUTE') as anon;

rollback;
