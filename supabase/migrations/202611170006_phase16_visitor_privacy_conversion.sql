-- Phase 1.6
-- 1. Visitor verification no longer reveals whether an address is registered.
--    For a registered (non-visitor) address the row is stored with
--    purpose = 'member_notice' and a random, never-sent code hash. The server
--    mails a login notice instead of a code. Limits, responses and the confirm
--    behaviour ("wrong code" until locked) are identical to a normal booking.
--    The "already reserved" pre-check is removed from the start step (it is
--    still enforced at booking time, after the code proves ownership).
-- 2. admin_convert_visitor_to_member(): removes only the 'ビジター' tag, keeps
--    other tags, reservations and history, and is audited.
begin;

-- ---------------------------------------------------------------------------
-- 1. Enumeration-safe visitor verification
-- ---------------------------------------------------------------------------
alter table public.visitor_verifications
  add column if not exists purpose text not null default 'booking'
  check (purpose in ('booking', 'member_notice'));

drop function if exists public.visitor_verification_start(uuid, text, text, text, uuid, text);
create function public.visitor_verification_start(
  p_id uuid, p_email text, p_full_name text, p_phone text, p_lesson_id uuid, p_code_hash text
)
returns jsonb   -- { expires_at, purpose }  (purpose is for the server only)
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
  v_active integer;
  v_purpose text;
  v_hash text := p_code_hash;
  v_expires timestamp with time zone;
begin
  select * into v_limits from public._visitor_limits();
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254
     or char_length(v_name) not between 1 and 100 or v_name ~ '[[:cntrl:]]'
     or (v_phone is not null and v_phone !~ '^[0-9+\-() ]{1,30}$')
     or p_code_hash !~ '^[0-9a-f]{64}$' then
    perform public._phase1_raise('INVALID_INPUT');
  end if;

  -- Same limit for every address, registered or not.
  perform pg_advisory_xact_lock(hashtext('visitor_verification:' || v_email));
  if (select count(*) from public.visitor_verifications
      where email = v_email and created_at > now() - interval '1 hour') >= v_limits.max_starts_per_email_hour then
    perform public._phase1_raise('VERIFICATION_RATE_LIMITED');
  end if;

  -- Lesson checks do not depend on the address.
  select * into v_lesson from public.lessons where id = p_lesson_id;
  if not found then perform public._phase1_raise('LESSON_NOT_FOUND'); end if;
  if coalesce(v_lesson.type, 'normal') <> 'normal' then perform public._phase1_raise('NOT_RESERVABLE'); end if;
  if now() > public.lesson_booking_deadline(v_lesson.start_time, v_lesson.type) then
    perform public._phase1_raise('DEADLINE_PASSED');
  end if;
  select count(*) into v_active from public.reservations where lesson_id = p_lesson_id and status in ('confirmed', 'attended');
  if v_active >= coalesce(v_lesson.capacity, 15) then perform public._phase1_raise('LESSON_FULL'); end if;

  if public._visitor_account_kind(v_email) = 'member' then
    v_purpose := 'member_notice';
    v_hash := encode(extensions.gen_random_bytes(32), 'hex'); -- never sent, cannot be entered
  else
    v_purpose := 'booking';
  end if;

  v_expires := now() + v_limits.code_ttl;
  insert into public.visitor_verifications (id, email, full_name, phone, lesson_id, code_hash, expires_at, purpose)
  values (p_id, v_email, v_name, v_phone, p_lesson_id, v_hash, v_expires, v_purpose);
  return jsonb_build_object('expires_at', v_expires, 'purpose', v_purpose);
end;
$$;

drop function if exists public.visitor_verification_resend(uuid, text);
create function public.visitor_verification_resend(p_id uuid, p_code_hash text)
returns jsonb   -- { expires_at, purpose }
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

  v_expires := now() + v_limits.code_ttl;
  update public.visitor_verifications
  set code_hash = case when v.purpose = 'member_notice' then encode(extensions.gen_random_bytes(32), 'hex') else p_code_hash end,
      send_count = send_count + 1, last_sent_at = now(), expires_at = v_expires
  where id = p_id;
  return jsonb_build_object('expires_at', v_expires, 'purpose', v.purpose);
end;
$$;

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

  -- A login-notice row behaves exactly like a wrong code, always.
  if v.purpose = 'member_notice' or p_code_hash is null or v.code_hash <> p_code_hash then
    update public.visitor_verifications set attempts = attempts + 1 where id = p_id;
    return jsonb_build_object('status', case when v.attempts + 1 >= v_limits.max_attempts then 'locked' else 'invalid' end,
                              'remaining', greatest(v_limits.max_attempts - v.attempts - 1, 0));
  end if;

  -- Only the address owner (correct code) can get here.
  v_kind := public._visitor_account_kind(v.email);
  if v_kind = 'member' then return jsonb_build_object('status', 'member_exists'); end if;

  update public.visitor_verifications set verified_at = now() where id = p_id;
  return jsonb_build_object('status', 'verified', 'email', v.email, 'full_name', v.full_name,
                            'phone', v.phone, 'lesson_id', v.lesson_id, 'account', v_kind);
end;
$$;

revoke all on function public.visitor_verification_start(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.visitor_verification_resend(uuid, text) from public, anon, authenticated;
grant execute on function public.visitor_verification_start(uuid, text, text, text, uuid, text) to service_role;
grant execute on function public.visitor_verification_resend(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Visitor -> member conversion
-- ---------------------------------------------------------------------------
create table if not exists public.member_events (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.profiles (id) on delete cascade,
  event text not null check (event in ('converted_to_member')),
  actor_id uuid references auth.users (id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now()
);
alter table public.member_events enable row level security;
revoke all privileges on table public.member_events from anon, authenticated, service_role;
grant select on table public.member_events to authenticated, service_role;
create policy phase16_member_events_admin_select on public.member_events
for select to authenticated using (public.is_admin());

-- Removes only the 'ビジター' tag. Reservations, tickets, notes and other tags
-- are untouched. Afterwards the address is a member address: the visitor code
-- flow only sends a login notice, and visitor_reserve_verified refuses it, so
-- the account can be reached only through normal login / password reset.
create or replace function public.admin_convert_visitor_to_member(p_user_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tags text[];
  v_new text[];
begin
  if auth.uid() is null then perform public._phase1_raise('NOT_AUTHENTICATED'); end if;
  if not public.is_admin() then perform public._phase1_raise('FORBIDDEN'); end if;

  select coalesce(tags, '{}') into v_tags from public.profiles where id = p_user_id for update;
  if not found then perform public._phase1_raise('MEMBER_NOT_FOUND'); end if;
  if not ('ビジター' = any (v_tags)) then perform public._phase1_raise('NOT_A_VISITOR'); end if;

  v_new := array_remove(v_tags, 'ビジター');
  update public.profiles set tags = v_new where id = p_user_id;
  insert into public.member_events (member_id, event, actor_id, detail)
  values (p_user_id, 'converted_to_member', auth.uid(), jsonb_build_object('tags_before', v_tags, 'tags_after', v_new));
  return v_new;
end;
$$;

revoke all on function public.admin_convert_visitor_to_member(uuid) from public, anon;
grant execute on function public.admin_convert_visitor_to_member(uuid) to authenticated;

commit;
