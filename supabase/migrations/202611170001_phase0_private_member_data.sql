-- Phase 0 proposal. Do not apply to production until the app deployment and
-- authenticated role smoke tests described in the release notes are ready.
begin;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.reservations enable row level security;
alter table public.user_tickets enable row level security;

-- GRANT is checked before RLS. Removing anon privileges guarantees that an
-- accidentally permissive legacy policy cannot expose these private tables.
revoke all privileges on table public.profiles from anon;
revoke all privileges on table public.reservations from anon;
revoke all privileges on table public.user_tickets from anon;

revoke all privileges on table public.profiles from authenticated;
revoke all privileges on table public.reservations from authenticated;
revoke all privileges on table public.user_tickets from authenticated;
grant select on table public.profiles to authenticated;
grant select, insert, update, delete on table public.reservations to authenticated;
grant select on table public.user_tickets to authenticated;

-- PostgreSQL combines permissive policies with OR. Keeping an unknown legacy
-- policy could silently bypass the Phase 0 rules, so replace the full policy
-- set on these three tables after exporting it with phase0_preflight.sql.
do $$
declare policy_record record;
begin
  for policy_record in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'reservations', 'user_tickets')
  loop
    execute format('drop policy %I on %I.%I', policy_record.policyname, policy_record.schemaname, policy_record.tablename);
  end loop;
end $$;

create policy phase0_profiles_select on public.profiles
for select to authenticated
using (id = auth.uid() or public.is_admin());

create policy phase0_reservations_select on public.reservations
for select to authenticated
using (user_id = auth.uid() or public.is_admin());

create policy phase0_reservations_insert on public.reservations
for insert to authenticated
with check (user_id = auth.uid() or public.is_admin());

create policy phase0_reservations_update on public.reservations
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy phase0_reservations_delete on public.reservations
for delete to authenticated
using (user_id = auth.uid() or public.is_admin());

create policy phase0_tickets_select on public.user_tickets
for select to authenticated
using (user_id = auth.uid() or public.is_admin());

commit;
