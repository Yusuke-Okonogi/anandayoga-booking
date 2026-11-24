-- READ-ONLY Phase 0.5 inventory. Run in Supabase SQL Editor against staging
-- before applying the Phase 0 migration. This script performs no DDL or DML.
begin transaction read only;

select c.relname as table_name, c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles', 'reservations', 'user_tickets')
order by c.relname;

select schemaname, tablename, policyname, permissive, roles, cmd,
       qual as using_expression, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'reservations', 'user_tickets')
order by tablename, policyname;

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'reservations', 'user_tickets')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

select tc.table_name, tc.constraint_name, tc.constraint_type,
       pg_get_constraintdef(pc.oid, true) as definition
from information_schema.table_constraints tc
join pg_constraint pc on pc.conname = tc.constraint_name
join pg_class rel on rel.oid = pc.conrelid and rel.relname = tc.table_name
join pg_namespace n on n.oid = rel.relnamespace and n.nspname = tc.table_schema
where tc.table_schema = 'public'
  and tc.table_name in ('profiles', 'reservations', 'user_tickets', 'lessons')
order by tc.table_name, tc.constraint_type, tc.constraint_name;

select event_object_table as table_name, trigger_name, action_timing,
       event_manipulation, action_statement
from information_schema.triggers
where event_object_schema = 'public'
  and event_object_table in ('profiles', 'reservations', 'user_tickets', 'lessons')
order by event_object_table, trigger_name, event_manipulation;

select n.nspname as schema_name, p.proname as function_name,
       pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.proname, arguments;

rollback;
