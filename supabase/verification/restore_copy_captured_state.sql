-- RESTORED TEST COPY: prod_state_check.sql result as captured by
-- restore_copy_lockdown.sql BEFORE the lockdown. Export as CSV and compare:
--   node scripts/compare-state-check.mjs prod_state.csv copy_state_captured.csv
select section, result from zz_restore_copy.captured_state order by n;
