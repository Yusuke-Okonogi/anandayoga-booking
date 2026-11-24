-- Run on the RESTORE TARGET right after loading roles.sql / schema.sql /
-- data.sql (see docs/production-migration-runbook.md, backup section).
--
-- `supabase db dump` does not include triggers on auth.users (the auth schema
-- is not part of schema.sql), so the sign-up trigger that creates the
-- profiles row must be re-created. Definition = production section
-- 19_triggers of prod_state_check.sql (2026-11-20).
-- Also fails loudly if the member_number sequence is behind the data
-- (new sign-ups would hit duplicate member numbers).
begin;

do $$
begin
  if not exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal
                 and tgfoid = 'public.handle_new_user()'::regprocedure) then
    create trigger on_auth_user_created after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
end $$;

do $$
declare v_seq bigint; v_max bigint;
begin
  select case when is_called then last_value else last_value - 1 end into v_seq from public.profiles_member_number_seq;
  select coalesce(max(member_number), 0) into v_max from public.profiles;
  if v_seq < v_max then
    raise exception 'RESTORE CHECK FAILED: profiles_member_number_seq (%) is behind max(member_number) (%)', v_seq, v_max;
  end if;
end $$;

commit;
