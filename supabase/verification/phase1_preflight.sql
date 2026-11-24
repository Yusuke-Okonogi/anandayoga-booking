-- READ-ONLY preflight for 202611170003 / 202611170004.
-- Every query must return zero rows (or the noted value) before applying.
begin transaction read only;

-- Statuses the new CHECK does not allow (NULL is converted to 'confirmed').
select status, count(*) from public.reservations
where status is not null and status not in ('confirmed', 'attended', 'cancelled')
group by status;

-- Duplicate active reservations that would break the partial unique index.
select lesson_id, user_id, count(*) from public.reservations
where coalesce(status, 'confirmed') in ('confirmed', 'attended')
group by lesson_id, user_id having count(*) > 1;

-- Negative ticket balances.
select id, remaining_count from public.user_tickets where remaining_count < 0;

-- Informational: how many notes will move to member_admin_notes.
select count(*) as notes_to_move from public.profiles where notes is not null and btrim(notes) <> '';

rollback;
