-- RESTORED TEST COPY ONLY. First statement to run on the project created by
-- "Restore to new project" (after turning the Data API off).
--
-- Creates the marker schema zz_restore_copy. The lockdown script and the
-- rehearsal bundle (node scripts/build-migration-bundle.mjs --rehearsal)
-- refuse to run unless this marker exists, so neither can be applied to
-- production by mistake. Production must never contain this schema.
--
-- The marker lives outside public / auth, so prod_state_check.sql,
-- prod_data_fingerprint.sql and restore_safety_check.sql results are not
-- affected by it (verified on staging 2026-11-21).
create schema if not exists zz_restore_copy;
revoke all on schema zz_restore_copy from public, anon, authenticated;
comment on schema zz_restore_copy is 'Restored TEST copy of anandayoga production. Delete this project after the rehearsal.';
select 'marker created on ' || current_database() || ' at ' || now() as result;
