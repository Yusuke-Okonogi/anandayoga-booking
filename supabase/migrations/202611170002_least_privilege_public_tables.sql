-- Least-privilege RLS and grants for every table in the public schema.
-- Runs after 202611170001_phase0_private_member_data.sql.
--
-- Phase 0 already covers profiles / reservations / user_tickets. This file:
--   1. Defines lessons / plans / announcements: public SELECT (same as the
--      cloud emergency state) and writes for administrators only. The admin
--      UI (app/(admin)/admin/page.tsx) still writes lessons and announcements
--      from the browser with the admin's own session, so the writes are
--      granted to authenticated and gated by public.is_admin() in RLS.
--   2. Tightens the Phase 0 member INSERT on reservations so a member can only
--      create a plain 'confirmed' reservation for themself, without a ticket.
--   3. Re-asserts the final grant matrix so the result does not depend on
--      earlier state.
--
-- TEMPORARY (until the Phase 1 RPC migration): members still INSERT / DELETE
-- their own reservations directly from the browser (app/booking/page.tsx,
-- app/(member)/mypage/page.tsx). Capacity, the 1-hour deadline and duplicate
-- bookings are NOT enforced by the database yet. Phase 1 should move these
-- into SECURITY DEFINER RPCs and revoke INSERT / DELETE on reservations from
-- authenticated.
begin;

-- ---------------------------------------------------------------------------
-- lessons / plans / announcements: replace every existing policy
-- ---------------------------------------------------------------------------
do $$
declare policy_record record;
begin
  for policy_record in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('lessons', 'plans', 'announcements')
  loop
    execute format('drop policy %I on %I.%I', policy_record.policyname, policy_record.schemaname, policy_record.tablename);
  end loop;
end $$;

alter table public.lessons enable row level security;
alter table public.plans enable row level security;
alter table public.announcements enable row level security;

revoke all privileges on table public.lessons, public.plans, public.announcements from anon, authenticated;
grant select on table public.lessons, public.plans, public.announcements to anon, authenticated;
grant insert, update, delete on table public.lessons, public.plans, public.announcements to authenticated;

create policy lp_lessons_select on public.lessons
for select to anon, authenticated using (true);
create policy lp_lessons_insert on public.lessons
for insert to authenticated with check (public.is_admin());
create policy lp_lessons_update on public.lessons
for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy lp_lessons_delete on public.lessons
for delete to authenticated using (public.is_admin());

create policy lp_plans_select on public.plans
for select to anon, authenticated using (true);
create policy lp_plans_insert on public.plans
for insert to authenticated with check (public.is_admin());
create policy lp_plans_update on public.plans
for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy lp_plans_delete on public.plans
for delete to authenticated using (public.is_admin());

create policy lp_announcements_select on public.announcements
for select to anon, authenticated using (true);
create policy lp_announcements_insert on public.announcements
for insert to authenticated with check (public.is_admin());
create policy lp_announcements_update on public.announcements
for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy lp_announcements_delete on public.announcements
for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- reservations: narrow the Phase 0 member INSERT (temporary, see header)
-- ---------------------------------------------------------------------------
drop policy if exists phase0_reservations_insert on public.reservations;
create policy phase0_reservations_insert on public.reservations
for insert to authenticated
with check (
  public.is_admin()
  or (
    user_id = auth.uid()
    and coalesce(status, 'confirmed') = 'confirmed'
    and used_ticket_id is null
  )
);

-- ---------------------------------------------------------------------------
-- Final grant matrix (anon / authenticated). service_role keeps ALL.
--   profiles      anon: -        authenticated: SELECT (own row / admin)
--   reservations  anon: -        authenticated: SELECT, INSERT, DELETE (own / admin), UPDATE (admin)
--   user_tickets  anon: -        authenticated: SELECT (own / admin)
--   lessons       anon: SELECT   authenticated: SELECT, write (admin)
--   plans         anon: SELECT   authenticated: SELECT, write (admin)
--   announcements anon: SELECT   authenticated: SELECT, write (admin)
-- No role can UPDATE profiles directly, so role self-promotion is impossible;
-- profile changes go through service-role API routes.
-- ---------------------------------------------------------------------------
revoke all privileges on table public.profiles, public.reservations, public.user_tickets from anon, authenticated;
grant select on table public.profiles to authenticated;
grant select, insert, update, delete on table public.reservations to authenticated;
grant select on table public.user_tickets to authenticated;

revoke all privileges on all sequences in schema public from anon, authenticated;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

commit;
