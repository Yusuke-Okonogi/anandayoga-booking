-- Phase 1.5: visitor email verification, visitor cancel links, and a single
-- source of truth for booking / cancellation deadlines.
--
-- * Visitor booking now requires an emailed one-time code. Codes and cancel
--   tokens are stored only as hashes (computed by the server: HMAC-SHA256 for
--   the 6-digit code with a server secret, SHA-256 for the 256-bit cancel
--   token). Expiry, attempt and resend limits are enforced here.
-- * No auth account is created before the code is verified (the server
--   creates it between visitor_verification_check and visitor_reserve_verified).
-- * visitor_reserve_lesson (Phase 1, unverified) is dropped.
-- * booking_deadline / cancel_deadline are computed fields on lessons and are
--   used by the RPCs, so the UI shows exactly what the DB enforces.
--
-- New error codes (SQLSTATE P0001): MEMBER_EXISTS, VERIFICATION_RATE_LIMITED,
--   VERIFICATION_NOT_FOUND, VERIFICATION_ALREADY_USED, RESEND_LIMIT,
--   RESEND_TOO_SOON, TOO_MANY_ATTEMPTS, CODE_EXPIRED, VERIFICATION_NOT_VERIFIED,
--   INVALID_TOKEN, TOKEN_USED, TOKEN_EXPIRED, INVALID_INPUT
begin;

-- ---------------------------------------------------------------------------
-- Deadlines (single source of truth)
-- ---------------------------------------------------------------------------
-- Personal lessons: the site text says "前々日まで", but the official rule is
-- not confirmed, so every type uses the same 1-hour rule here. Change only
-- this function once the rule is decided.
create or replace function public.lesson_booking_deadline(p_start timestamp with time zone, p_type text)
returns timestamp with time zone
language sql immutable
set search_path = public, pg_temp
as $$ select p_start - interval '1 hour' $$;

create or replace function public.lesson_cancel_deadline(p_start timestamp with time zone, p_type text)
returns timestamp with time zone
language sql immutable
set search_path = public, pg_temp
as $$ select p_start - interval '1 hour' $$;

-- Computed fields: GET /lessons?select=*,booking_deadline,cancel_deadline
create or replace function public.booking_deadline(public.lessons)
returns timestamp with time zone
language sql stable
set search_path = public, pg_temp
as $$ select public.lesson_booking_deadline($1.start_time, $1.type) $$;

create or replace function public.cancel_deadline(public.lessons)
returns timestamp with time zone
language sql stable
set search_path = public, pg_temp
as $$ select public.lesson_cancel_deadline($1.start_time, $1.type) $$;

-- Lets the UI align its clock with the DB clock that enforces deadlines.
create or replace function public.server_now()
returns timestamp with time zone
language sql stable
as $$ select now() $$;

-- Re-define the Phase 1 core functions to use the deadline functions.
create or replace function public._reservation_create(
  p_user_id uuid, p_lesson_id uuid, p_actor_id uuid, p_source text, p_override boolean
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
  select * into v_lesson from public.lessons where id = p_lesson_id for update;
  if not found then perform public._phase1_raise('LESSON_NOT_FOUND'); end if;

  if not exists (select 1 from public.profiles where id = p_user_id) then
    perform public._phase1_raise('MEMBER_NOT_FOUND');
  end if;

  if p_source <> 'admin' and coalesce(v_lesson.type, 'normal') <> 'normal' then
    perform public._phase1_raise('NOT_RESERVABLE');
  end if;

  if exists (
    select 1 from public.reservations
    where lesson_id = p_lesson_id and user_id = p_user_id and status in ('confirmed', 'attended')
  ) then
    perform public._phase1_raise('ALREADY_RESERVED');
  end if;

  v_deadline_passed := now() > public.lesson_booking_deadline(v_lesson.start_time, v_lesson.type);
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
  p_reservation_id uuid, p_owner_id uuid, p_actor_id uuid, p_source text, p_override boolean, p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_res public.reservations%rowtype;
  v_lesson public.lessons%rowtype;
  v_deadline_passed boolean;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
begin
  select * into v_res from public.reservations
  where id = p_reservation_id and (p_owner_id is null or user_id = p_owner_id)
  for update;
  if not found then perform public._phase1_raise('RESERVATION_NOT_FOUND'); end if;

  if v_res.status = 'cancelled' then perform public._phase1_raise('ALREADY_CANCELLED'); end if;
  if v_res.status = 'attended' and not p_override then perform public._phase1_raise('ALREADY_ATTENDED'); end if;

  select * into v_lesson from public.lessons where id = v_res.lesson_id;
  v_deadline_passed := now() > public.lesson_cancel_deadline(v_lesson.start_time, v_lesson.type);
  if v_deadline_passed and not p_override then
    perform public._phase1_raise('CANCEL_DEADLINE_PASSED');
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
-- Visitor verification
-- ---------------------------------------------------------------------------
create table if not exists public.visitor_verifications (
  id uuid primary key,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  full_name text not null check (char_length(full_name) between 1 and 100),
  phone text check (phone is null or char_length(phone) <= 30),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  code_hash text not null check (char_length(code_hash) = 64),
  attempts integer not null default 0,
  send_count integer not null default 1,
  last_sent_at timestamp with time zone not null default now(),
  expires_at timestamp with time zone not null,
  verified_at timestamp with time zone,
  consumed_at timestamp with time zone,
  user_id uuid references auth.users (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  created_at timestamp with time zone not null default now()
);
create index if not exists visitor_verifications_email_created_idx on public.visitor_verifications (email, created_at);

create table if not exists public.visitor_cancel_tokens (
  token_hash text primary key check (char_length(token_hash) = 64),
  reservation_id uuid not null unique references public.reservations (id) on delete cascade,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);

-- Server-only tables: RLS on, no grants for API roles. service_role can only
-- read them (writes go through the RPCs below).
alter table public.visitor_verifications enable row level security;
alter table public.visitor_cancel_tokens enable row level security;
revoke all privileges on table public.visitor_verifications, public.visitor_cancel_tokens from anon, authenticated, service_role;
grant select on table public.visitor_verifications, public.visitor_cancel_tokens to service_role;

-- Limits
create or replace function public._visitor_limits()
returns table (code_ttl interval, max_attempts integer, max_sends integer, resend_cooldown interval,
               max_starts_per_email_hour integer, verified_window interval)
language sql immutable
as $$ select interval '10 minutes', 5, 3, interval '60 seconds', 3, interval '15 minutes' $$;

-- An address that already belongs to a real account must log in instead.
-- Visitor-only accounts (tag 'ビジター', not admin) may book again by code.
create or replace function public._visitor_account_kind(p_email text)
returns text   -- 'none' | 'visitor' | 'member'
language sql stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when u.id is null then 'none'
    when p.id is not null and 'ビジター' = any (coalesce(p.tags, '{}')) and coalesce(p.role, 'member') <> 'admin' then 'visitor'
    else 'member'
  end
  from (select 1) one
  left join auth.users u on lower(u.email) = lower(p_email)
  left join public.profiles p on p.id = u.id
  limit 1
$$;

create or replace function public.visitor_verification_start(
  p_id uuid, p_email text, p_full_name text, p_phone text, p_lesson_id uuid, p_code_hash text
)
returns timestamp with time zone
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_lesson public.lessons%rowtype;
  v_limits record;
  v_kind text;
  v_active integer;
  v_expires timestamp with time zone;
begin
  select * into v_limits from public._visitor_limits();
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254
     or char_length(v_name) not between 1 and 100 or v_name ~ '[[:cntrl:]]'
     or (v_phone is not null and v_phone !~ '^[0-9+\-() ]{1,30}$')
     or p_code_hash !~ '^[0-9a-f]{64}$' then
    perform public._phase1_raise('INVALID_INPUT');
  end if;

  v_kind := public._visitor_account_kind(v_email);
  if v_kind = 'member' then perform public._phase1_raise('MEMBER_EXISTS'); end if;

  -- Serialise starts for the same address so the hourly limit cannot be raced.
  perform pg_advisory_xact_lock(hashtext('visitor_verification:' || v_email));
  if (select count(*) from public.visitor_verifications
      where email = v_email and created_at > now() - interval '1 hour') >= v_limits.max_starts_per_email_hour then
    perform public._phase1_raise('VERIFICATION_RATE_LIMITED');
  end if;

  -- Early, non-authoritative lesson checks (re-checked under lock at booking).
  select * into v_lesson from public.lessons where id = p_lesson_id;
  if not found then perform public._phase1_raise('LESSON_NOT_FOUND'); end if;
  if coalesce(v_lesson.type, 'normal') <> 'normal' then perform public._phase1_raise('NOT_RESERVABLE'); end if;
  if now() > public.lesson_booking_deadline(v_lesson.start_time, v_lesson.type) then
    perform public._phase1_raise('DEADLINE_PASSED');
  end if;
  select count(*) into v_active from public.reservations where lesson_id = p_lesson_id and status in ('confirmed', 'attended');
  if v_active >= coalesce(v_lesson.capacity, 15) then perform public._phase1_raise('LESSON_FULL'); end if;
  if v_kind = 'visitor' and exists (
    select 1 from public.reservations r join auth.users u on u.id = r.user_id
    where lower(u.email) = v_email and r.lesson_id = p_lesson_id and r.status in ('confirmed', 'attended')
  ) then
    perform public._phase1_raise('ALREADY_RESERVED');
  end if;

  v_expires := now() + v_limits.code_ttl;
  insert into public.visitor_verifications (id, email, full_name, phone, lesson_id, code_hash, expires_at)
  values (p_id, v_email, v_name, v_phone, p_lesson_id, p_code_hash, v_expires);
  return v_expires;
end;
$$;

create or replace function public.visitor_verification_resend(p_id uuid, p_code_hash text)
returns timestamp with time zone
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.visitor_verifications%rowtype;
  v_limits record;
  v_expires timestamp with time zone;
begin
  select * into v_limits from public._visitor_limits();
  if p_code_hash !~ '^[0-9a-f]{64}$' then perform public._phase1_raise('INVALID_INPUT'); end if;
  select * into v from public.visitor_verifications where id = p_id for update;
  if not found then perform public._phase1_raise('VERIFICATION_NOT_FOUND'); end if;
  if v.verified_at is not null or v.consumed_at is not null then perform public._phase1_raise('VERIFICATION_ALREADY_USED'); end if;
  if v.attempts >= v_limits.max_attempts then perform public._phase1_raise('TOO_MANY_ATTEMPTS'); end if;
  if v.send_count >= v_limits.max_sends then perform public._phase1_raise('RESEND_LIMIT'); end if;
  if v.last_sent_at > now() - v_limits.resend_cooldown then perform public._phase1_raise('RESEND_TOO_SOON'); end if;

  -- Attempts are NOT reset: at most max_attempts guesses per verification.
  v_expires := now() + v_limits.code_ttl;
  update public.visitor_verifications
  set code_hash = p_code_hash, send_count = send_count + 1, last_sent_at = now(), expires_at = v_expires
  where id = p_id;
  return v_expires;
end;
$$;

-- Returns a status instead of raising so the attempt counter is committed
-- even when the code is wrong.
create or replace function public.visitor_verification_check(p_id uuid, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.visitor_verifications%rowtype;
  v_limits record;
  v_kind text;
begin
  select * into v_limits from public._visitor_limits();
  select * into v from public.visitor_verifications where id = p_id for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v.verified_at is not null or v.consumed_at is not null then return jsonb_build_object('status', 'already_used'); end if;
  if v.attempts >= v_limits.max_attempts then return jsonb_build_object('status', 'locked'); end if;
  if v.expires_at < now() then return jsonb_build_object('status', 'expired'); end if;

  if p_code_hash is null or v.code_hash <> p_code_hash then
    update public.visitor_verifications set attempts = attempts + 1 where id = p_id;
    return jsonb_build_object('status', case when v.attempts + 1 >= v_limits.max_attempts then 'locked' else 'invalid' end,
                              'remaining', greatest(v_limits.max_attempts - v.attempts - 1, 0));
  end if;

  -- The address may have become a full member account since the code was sent.
  v_kind := public._visitor_account_kind(v.email);
  if v_kind = 'member' then return jsonb_build_object('status', 'member_exists'); end if;

  update public.visitor_verifications set verified_at = now() where id = p_id;
  return jsonb_build_object('status', 'verified', 'email', v.email, 'full_name', v.full_name,
                            'phone', v.phone, 'lesson_id', v.lesson_id, 'account', v_kind);
end;
$$;

create or replace function public.visitor_reserve_verified(p_id uuid, p_user_id uuid, p_cancel_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.visitor_verifications%rowtype;
  v_limits record;
  v_reservation uuid;
  v_start timestamp with time zone;
begin
  select * into v_limits from public._visitor_limits();
  if p_cancel_token_hash !~ '^[0-9a-f]{64}$' then perform public._phase1_raise('INVALID_INPUT'); end if;
  select * into v from public.visitor_verifications where id = p_id for update;
  if not found then perform public._phase1_raise('VERIFICATION_NOT_FOUND'); end if;
  if v.consumed_at is not null then perform public._phase1_raise('VERIFICATION_ALREADY_USED'); end if;
  if v.verified_at is null or v.verified_at < now() - v_limits.verified_window then
    perform public._phase1_raise('VERIFICATION_NOT_VERIFIED');
  end if;

  -- The account must own the verified address and be visitor-only.
  if not exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = p_user_id and lower(u.email) = v.email
      and 'ビジター' = any (coalesce(p.tags, '{}')) and coalesce(p.role, 'member') <> 'admin'
  ) then
    perform public._phase1_raise('VISITOR_NOT_VERIFIED');
  end if;

  v_reservation := public._reservation_create(p_user_id, v.lesson_id, p_user_id, 'visitor', false);

  select start_time into v_start from public.lessons where id = v.lesson_id;
  insert into public.visitor_cancel_tokens (token_hash, reservation_id, expires_at)
  values (p_cancel_token_hash, v_reservation, v_start);

  update public.visitor_verifications
  set consumed_at = now(), user_id = p_user_id, reservation_id = v_reservation
  where id = p_id;
  return v_reservation;
end;
$$;

-- Read-only view of what a cancel link points to (no state change, so mail
-- scanners that prefetch links cannot cancel anything).
create or replace function public.visitor_cancel_preview(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.visitor_cancel_tokens%rowtype;
  r public.reservations%rowtype;
  l public.lessons%rowtype;
begin
  select * into t from public.visitor_cancel_tokens where token_hash = p_token_hash;
  if not found then perform public._phase1_raise('INVALID_TOKEN'); end if;
  select * into r from public.reservations where id = t.reservation_id;
  select * into l from public.lessons where id = r.lesson_id;
  return jsonb_build_object(
    'lesson_title', l.title, 'instructor_name', l.instructor_name, 'start_time', l.start_time,
    'cancel_deadline', public.lesson_cancel_deadline(l.start_time, l.type),
    'reservation_status', r.status, 'token_used', t.used_at is not null,
    'token_expired', t.expires_at < now(), 'server_now', now()
  );
end;
$$;

create or replace function public.visitor_cancel_with_token(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.visitor_cancel_tokens%rowtype;
  v_user uuid;
begin
  select * into t from public.visitor_cancel_tokens where token_hash = p_token_hash for update;
  if not found then perform public._phase1_raise('INVALID_TOKEN'); end if;
  if t.used_at is not null then perform public._phase1_raise('TOKEN_USED'); end if;
  if t.expires_at < now() then perform public._phase1_raise('TOKEN_EXPIRED'); end if;

  select user_id into v_user from public.reservations where id = t.reservation_id;
  -- Same rules as members (deadline, already cancelled / attended); audited
  -- with source 'visitor'. Any failure rolls back and leaves the token unused.
  perform public._reservation_cancel(t.reservation_id, v_user, v_user, 'visitor', false, 'ビジターによるキャンセル（メールリンク）');
  update public.visitor_cancel_tokens set used_at = now() where token_hash = p_token_hash;
  return t.reservation_id;
end;
$$;

drop function if exists public.visitor_reserve_lesson(uuid, uuid);

-- ---------------------------------------------------------------------------
-- EXECUTE privileges
-- ---------------------------------------------------------------------------
revoke all on function public._visitor_limits() from public, anon, authenticated, service_role;
revoke all on function public._visitor_account_kind(text) from public, anon, authenticated, service_role;
revoke all on function public._reservation_create(uuid, uuid, uuid, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public._reservation_cancel(uuid, uuid, uuid, text, boolean, text) from public, anon, authenticated, service_role;

revoke all on function public.visitor_verification_start(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.visitor_verification_resend(uuid, text) from public, anon, authenticated;
revoke all on function public.visitor_verification_check(uuid, text) from public, anon, authenticated;
revoke all on function public.visitor_reserve_verified(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.visitor_cancel_preview(text) from public, anon, authenticated;
revoke all on function public.visitor_cancel_with_token(text) from public, anon, authenticated;
grant execute on function public.visitor_verification_start(uuid, text, text, text, uuid, text) to service_role;
grant execute on function public.visitor_verification_resend(uuid, text) to service_role;
grant execute on function public.visitor_verification_check(uuid, text) to service_role;
grant execute on function public.visitor_reserve_verified(uuid, uuid, text) to service_role;
grant execute on function public.visitor_cancel_preview(text) to service_role;
grant execute on function public.visitor_cancel_with_token(text) to service_role;

-- Deadline helpers are harmless and needed wherever lessons are readable.
grant execute on function public.lesson_booking_deadline(timestamp with time zone, text) to anon, authenticated, service_role;
grant execute on function public.lesson_cancel_deadline(timestamp with time zone, text) to anon, authenticated, service_role;
grant execute on function public.booking_deadline(public.lessons) to anon, authenticated, service_role;
grant execute on function public.cancel_deadline(public.lessons) to anon, authenticated, service_role;
grant execute on function public.server_now() to anon, authenticated, service_role;

commit;
