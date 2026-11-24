-- Phase 1: reservations are written only through transactional RPCs.
--
-- * Soft cancellation (status = 'cancelled' + cancelled_at / cancelled_by /
--   cancellation_reason). Cancelled rows do not count toward capacity and do
--   not block re-booking (partial unique index).
-- * Every write locks the lesson row (capacity) or reservation row (cancel /
--   check-in) inside one function call = one transaction; any exception rolls
--   the whole call back.
-- * Admin exceptions (over capacity / past deadline) need an explicit
--   p_override = true and are recorded in reservation_events.admin_override.
-- * authenticated loses INSERT / UPDATE / DELETE on reservations (ends the
--   temporary Phase 0 browser writes).
--
-- Error contract: functions raise SQLSTATE P0001 with one of these messages:
--   NOT_AUTHENTICATED, FORBIDDEN, MEMBER_NOT_FOUND, LESSON_NOT_FOUND,
--   NOT_RESERVABLE, DEADLINE_PASSED, LESSON_FULL, ALREADY_RESERVED,
--   RESERVATION_NOT_FOUND, ALREADY_CANCELLED, ALREADY_ATTENDED,
--   CANCEL_DEADLINE_PASSED, RESERVATION_CANCELLED, VISITOR_NOT_VERIFIED,
--   LESSON_HAS_RESERVATIONS
--
-- Before applying to a database with existing data run the preflight in
-- supabase/verification/phase1_preflight.sql (unknown statuses, duplicates,
-- negative ticket counts make this migration fail on purpose).
begin;

-- ---------------------------------------------------------------------------
-- reservations: columns and constraints
-- ---------------------------------------------------------------------------
alter table public.reservations
  add column if not exists cancelled_at timestamp with time zone,
  add column if not exists cancelled_by uuid,
  add column if not exists cancellation_reason text,
  add column if not exists attended_at timestamp with time zone,
  add column if not exists created_by uuid;

update public.reservations set status = 'confirmed' where status is null;
-- Legacy rows already marked 'cancelled' (the old app deleted instead, but
-- manual edits may exist) have no cancellation time. Fill it from created_at
-- and label it, so reservations_cancel_fields_check below cannot fail on them.
-- Fills NULLs only; never overwrites or deletes anything.
update public.reservations
set cancelled_at = created_at,
    cancellation_reason = coalesce(cancellation_reason, 'legacy: cancelled before Phase 1 (time unknown)')
where status = 'cancelled' and cancelled_at is null;
alter table public.reservations alter column status set default 'confirmed';
alter table public.reservations alter column status set not null;

alter table public.reservations
  add constraint reservations_status_check
    check (status in ('confirmed', 'attended', 'cancelled')),
  add constraint reservations_cancel_fields_check
    check ((status = 'cancelled') = (cancelled_at is not null)),
  add constraint reservations_cancellation_reason_length
    check (cancellation_reason is null or char_length(cancellation_reason) <= 500),
  add constraint reservations_cancelled_by_fkey
    foreign key (cancelled_by) references auth.users (id) on delete set null,
  add constraint reservations_created_by_fkey
    foreign key (created_by) references auth.users (id) on delete set null;

-- One active (confirmed / attended) reservation per member and lesson.
-- Cancelled rows are excluded, so a member can re-book after cancelling.
create unique index if not exists reservations_active_member_lesson_key
  on public.reservations (lesson_id, user_id)
  where status in ('confirmed', 'attended');

create index if not exists reservations_lesson_active_idx
  on public.reservations (lesson_id)
  where status in ('confirmed', 'attended');
create index if not exists reservations_user_id_idx on public.reservations (user_id);

-- Ticket counts can never go negative (no consumption logic yet, see
-- docs/phase1-reservations.md).
alter table public.user_tickets
  add constraint user_tickets_remaining_count_nonnegative check (remaining_count >= 0);

-- ---------------------------------------------------------------------------
-- Audit trail
-- ---------------------------------------------------------------------------
create table if not exists public.reservation_events (
  id bigint generated always as identity primary key,
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  event text not null check (event in ('reserved', 'cancelled', 'checked_in', 'check_in_undone')),
  source text not null check (source in ('member', 'admin', 'visitor')),
  actor_id uuid references auth.users (id) on delete set null,
  admin_override boolean not null default false,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now()
);
create index if not exists reservation_events_reservation_idx on public.reservation_events (reservation_id);

alter table public.reservation_events enable row level security;
-- Default privileges may have granted ALL on the new table; start from zero.
revoke all privileges on table public.reservation_events from anon, authenticated, service_role;
grant select on table public.reservation_events to authenticated;
grant select, delete on table public.reservation_events to service_role;
create policy phase1_reservation_events_admin_select on public.reservation_events
for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- reservations: browser writes end here
-- ---------------------------------------------------------------------------
drop policy if exists phase0_reservations_insert on public.reservations;
drop policy if exists phase0_reservations_update on public.reservations;
drop policy if exists phase0_reservations_delete on public.reservations;
revoke insert, update, delete on table public.reservations from anon, authenticated;
-- Server routes (service_role) must also create / change reservations through
-- the RPCs. DELETE stays for the admin member-deletion API.
revoke insert, update on table public.reservations from service_role;

-- ---------------------------------------------------------------------------
-- Internal helpers (no EXECUTE for API roles; called by the wrappers below,
-- which run as the function owner)
-- ---------------------------------------------------------------------------
create or replace function public._phase1_raise(p_code text)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception using errcode = 'P0001', message = p_code;
end;
$$;

create or replace function public._reservation_create(
  p_user_id uuid,
  p_lesson_id uuid,
  p_actor_id uuid,
  p_source text,
  p_override boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lesson public.lessons%rowtype;
  v_active integer;
  v_capacity integer;
  v_deadline_passed boolean;
  v_full boolean;
  v_id uuid;
begin
  -- Serialises every booking for this lesson until commit.
  select * into v_lesson from public.lessons where id = p_lesson_id for update;
  if not found then perform public._phase1_raise('LESSON_NOT_FOUND'); end if;

  if not exists (select 1 from public.profiles where id = p_user_id) then
    perform public._phase1_raise('MEMBER_NOT_FOUND');
  end if;

  -- Members and visitors can book group classes only; personal sessions are
  -- requests and training is not bookable. Admins may book any type.
  if p_source <> 'admin' and coalesce(v_lesson.type, 'normal') <> 'normal' then
    perform public._phase1_raise('NOT_RESERVABLE');
  end if;

  if exists (
    select 1 from public.reservations
    where lesson_id = p_lesson_id and user_id = p_user_id and status in ('confirmed', 'attended')
  ) then
    perform public._phase1_raise('ALREADY_RESERVED');
  end if;

  v_deadline_passed := now() > v_lesson.start_time - interval '1 hour';
  if v_deadline_passed and not p_override then
    perform public._phase1_raise('DEADLINE_PASSED');
  end if;

  select count(*) into v_active from public.reservations
  where lesson_id = p_lesson_id and status in ('confirmed', 'attended');
  v_capacity := coalesce(v_lesson.capacity, 15);
  v_full := v_active >= v_capacity;
  if v_full and not p_override then
    perform public._phase1_raise('LESSON_FULL');
  end if;

  begin
    insert into public.reservations (user_id, lesson_id, status, created_by)
    values (p_user_id, p_lesson_id, 'confirmed', p_actor_id)
    returning id into v_id;
  exception when unique_violation then
    perform public._phase1_raise('ALREADY_RESERVED');
  end;

  insert into public.reservation_events (reservation_id, event, source, actor_id, admin_override, detail)
  values (
    v_id, 'reserved', p_source, p_actor_id,
    p_override and (v_deadline_passed or v_full),
    jsonb_build_object('active_before', v_active, 'capacity', v_capacity,
                       'deadline_passed', v_deadline_passed, 'over_capacity', v_full)
  );
  return v_id;
end;
$$;

create or replace function public._reservation_cancel(
  p_reservation_id uuid,
  p_owner_id uuid,          -- null = any owner (admin)
  p_actor_id uuid,
  p_source text,
  p_override boolean,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_res public.reservations%rowtype;
  v_start timestamp with time zone;
  v_deadline_passed boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_res from public.reservations
  where id = p_reservation_id and (p_owner_id is null or user_id = p_owner_id)
  for update;
  -- Another member's reservation looks exactly like a missing one.
  if not found then perform public._phase1_raise('RESERVATION_NOT_FOUND'); end if;

  if v_res.status = 'cancelled' then perform public._phase1_raise('ALREADY_CANCELLED'); end if;
  if v_res.status = 'attended' and not p_override then perform public._phase1_raise('ALREADY_ATTENDED'); end if;

  select start_time into v_start from public.lessons where id = v_res.lesson_id;
  v_deadline_passed := now() > v_start - interval '1 hour';
  if v_deadline_passed and not p_override then
    perform public._phase1_raise('CANCEL_DEADLINE_PASSED');
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    v_reason := left(v_reason, 500);
  end if;

  update public.reservations
  set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor_id,
      cancellation_reason = v_reason, attended_at = null
  where id = p_reservation_id;

  insert into public.reservation_events (reservation_id, event, source, actor_id, admin_override, detail)
  values (
    p_reservation_id, 'cancelled', p_source, p_actor_id,
    p_override and (v_deadline_passed or v_res.status = 'attended'),
    jsonb_build_object('previous_status', v_res.status, 'deadline_passed', v_deadline_passed, 'reason', v_reason)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Public RPCs
-- ---------------------------------------------------------------------------

-- Member books a lesson for themself.
create or replace function public.reserve_lesson(p_lesson_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  return public._reservation_create(v_uid, p_lesson_id, v_uid, 'member', false);
end;
$$;

-- Member cancels their own reservation (deadline: 1 hour before start).
create or replace function public.cancel_reservation(p_reservation_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  perform public._reservation_cancel(p_reservation_id, v_uid, v_uid, 'member', false, p_reason);
end;
$$;

-- Admin books on behalf of a member. p_override = true explicitly bypasses
-- capacity and deadline (never the duplicate rule) and is audited.
create or replace function public.admin_reserve_lesson(p_lesson_id uuid, p_user_id uuid, p_override boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  if not public.is_admin() then perform public._phase1_raise('FORBIDDEN'); end if;
  return public._reservation_create(p_user_id, p_lesson_id, auth.uid(), 'admin', coalesce(p_override, false));
end;
$$;

-- Admin cancels any reservation. p_override = true explicitly allows past the
-- deadline or an attended reservation, and is audited.
create or replace function public.admin_cancel_reservation(p_reservation_id uuid, p_reason text default null, p_override boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  if not public.is_admin() then perform public._phase1_raise('FORBIDDEN'); end if;
  perform public._reservation_cancel(p_reservation_id, null, auth.uid(), 'admin', coalesce(p_override, false), p_reason);
end;
$$;

-- Admin check-in / undo. Cancelled reservations cannot be checked in.
create or replace function public.admin_set_attendance(p_reservation_id uuid, p_attended boolean)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_res public.reservations%rowtype;
begin
  if auth.uid() is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  if not public.is_admin() then perform public._phase1_raise('FORBIDDEN'); end if;

  select * into v_res from public.reservations where id = p_reservation_id for update;
  if not found then perform public._phase1_raise('RESERVATION_NOT_FOUND'); end if;
  if v_res.status = 'cancelled' then perform public._phase1_raise('RESERVATION_CANCELLED'); end if;

  if p_attended and v_res.status <> 'attended' then
    update public.reservations set status = 'attended', attended_at = now() where id = p_reservation_id;
    insert into public.reservation_events (reservation_id, event, source, actor_id)
    values (p_reservation_id, 'checked_in', 'admin', auth.uid());
  elsif not p_attended and v_res.status = 'attended' then
    update public.reservations set status = 'confirmed', attended_at = null where id = p_reservation_id;
    insert into public.reservation_events (reservation_id, event, source, actor_id)
    values (p_reservation_id, 'check_in_undone', 'admin', auth.uid());
  end if;
  return case when p_attended then 'attended' else 'confirmed' end;
end;
$$;

-- Admin deletes a lesson. Refused while confirmed / attended reservations
-- exist (cancel them first); cancelled rows are removed with the lesson.
create or replace function public.admin_delete_lesson(p_lesson_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  if not public.is_admin() then perform public._phase1_raise('FORBIDDEN'); end if;
  perform 1 from public.lessons where id = p_lesson_id for update;
  if not found then perform public._phase1_raise('LESSON_NOT_FOUND'); end if;
  if exists (select 1 from public.reservations where lesson_id = p_lesson_id and status in ('confirmed', 'attended')) then
    perform public._phase1_raise('LESSON_HAS_RESERVATIONS');
  end if;
  delete from public.reservations where lesson_id = p_lesson_id;
  delete from public.lessons where id = p_lesson_id;
end;
$$;

-- Visitor booking, server side only (service_role). The account must be a
-- visitor account created in the same request (tag 'ビジター', created within
-- 15 minutes, no reservations yet). Email ownership is NOT verified yet.
create or replace function public.visitor_reserve_lesson(p_user_id uuid, p_lesson_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = p_user_id
      and 'ビジター' = any (coalesce(p.tags, '{}'))
      and coalesce(p.role, 'member') <> 'admin'
      and u.created_at > now() - interval '15 minutes'
  ) or exists (select 1 from public.reservations where user_id = p_user_id) then
    perform public._phase1_raise('VISITOR_NOT_VERIFIED');
  end if;
  return public._reservation_create(p_user_id, p_lesson_id, p_user_id, 'visitor', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- EXECUTE privileges
-- ---------------------------------------------------------------------------
revoke all on function public._phase1_raise(text) from public, anon, authenticated, service_role;
revoke all on function public._reservation_create(uuid, uuid, uuid, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public._reservation_cancel(uuid, uuid, uuid, text, boolean, text) from public, anon, authenticated, service_role;

revoke all on function public.reserve_lesson(uuid) from public, anon;
revoke all on function public.cancel_reservation(uuid, text) from public, anon;
revoke all on function public.admin_reserve_lesson(uuid, uuid, boolean) from public, anon;
revoke all on function public.admin_cancel_reservation(uuid, text, boolean) from public, anon;
revoke all on function public.admin_set_attendance(uuid, boolean) from public, anon;
revoke all on function public.admin_delete_lesson(uuid) from public, anon;
revoke all on function public.visitor_reserve_lesson(uuid, uuid) from public, anon, authenticated;

grant execute on function public.reserve_lesson(uuid) to authenticated;
grant execute on function public.cancel_reservation(uuid, text) to authenticated;
grant execute on function public.admin_reserve_lesson(uuid, uuid, boolean) to authenticated;
grant execute on function public.admin_cancel_reservation(uuid, text, boolean) to authenticated;
grant execute on function public.admin_set_attendance(uuid, boolean) to authenticated;
grant execute on function public.admin_delete_lesson(uuid) to authenticated;
grant execute on function public.visitor_reserve_lesson(uuid, uuid) to service_role;

commit;
