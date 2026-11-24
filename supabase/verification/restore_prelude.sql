-- Run on the RESTORE TARGET (an empty, separate Supabase project) BEFORE
-- loading schema.sql from `supabase db dump`.
--
-- Why: a new Supabase project grants ALL on every new public table /
-- sequence / function to anon and authenticated (default privileges).
-- pg_dump's schema.sql only re-adds the GRANTs the source had; it never
-- revokes the target's defaults. Without this prelude, a restored copy of
-- production ends up with anon INSERT/UPDATE/DELETE/TRUNCATE on profiles,
-- reservations, user_tickets, lessons, plans and announcements, and the
-- legacy USING (true) policies make every row readable and writable by
-- anyone (reproduced in staging on 2026-11-21).
--
-- With this prelude the restored tables get exactly the source's GRANTs.
-- schema.sql re-creates the source's own ALTER DEFAULT PRIVILEGES at its end.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
