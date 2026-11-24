-- Phase 1: move staff-only notes out of profiles.
--
-- profiles is readable by the member themself (phase0_profiles_select), so
-- profiles.notes leaked staff notes to members. The notes are copied into an
-- admin-only table, then profiles.notes is cleared and locked to NULL.
-- The column itself is kept for now (no destructive DDL); drop it in a later
-- migration once production has been verified.
begin;

create table if not exists public.member_admin_notes (
  member_id uuid primary key references public.profiles (id) on delete cascade,
  -- No length limit here so every legacy note can be copied; the admin API
  -- limits new input to 2000 characters.
  notes text not null,
  updated_at timestamp with time zone not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

-- Copy existing notes (idempotent).
insert into public.member_admin_notes (member_id, notes)
select id, notes from public.profiles
where notes is not null and btrim(notes) <> ''
on conflict (member_id) do nothing;

-- Clear only rows whose note is now safely in member_admin_notes (or blank).
-- If anything were left, the CHECK below fails and the whole migration rolls
-- back, so no note can be lost.
update public.profiles p set notes = null
where p.notes is not null
  and (btrim(p.notes) = '' or exists (select 1 from public.member_admin_notes n where n.member_id = p.id));

alter table public.profiles
  add constraint profiles_notes_moved_check check (notes is null);

alter table public.member_admin_notes enable row level security;
revoke all privileges on table public.member_admin_notes from anon, authenticated, service_role;
grant select, insert, update, delete on table public.member_admin_notes to authenticated;
grant all privileges on table public.member_admin_notes to service_role;

create policy phase1_admin_notes_select on public.member_admin_notes
for select to authenticated using (public.is_admin());
create policy phase1_admin_notes_insert on public.member_admin_notes
for insert to authenticated with check (public.is_admin());
create policy phase1_admin_notes_update on public.member_admin_notes
for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy phase1_admin_notes_delete on public.member_admin_notes
for delete to authenticated using (public.is_admin());

commit;
