-- RESTORED TEST COPY: data fingerprint as captured right after the restore
-- (inside restore_copy_lockdown.sql). This is the BASELINE for the data
-- retention check of the migration rehearsal:
--   node scripts/compare-state-check.mjs copy_fp_restored.csv copy_fp_after.csv
select dataset, rows, fingerprint from zz_restore_copy.captured_fp order by n;
