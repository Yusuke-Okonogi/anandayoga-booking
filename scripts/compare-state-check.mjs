// Compares two CSV exports of supabase/verification/prod_state_check.sql
// (or of prod_data_fingerprint.sql / restore_copy_captured_*.sql)
// (Supabase SQL Editor "Export -> CSV", or `psql --csv`), section by section.
// JSON is compared semantically: key order, array order and whitespace are
// ignored. Offline only; reads two local files, prints SAME / DIFF.
//
//   node scripts/compare-state-check.mjs prod_state.csv copy_state.csv
//
// Sections that legitimately differ between two databases are skipped:
// 00_meta (time / size) and 33_activity (connections).
// Exit code 1 when any compared section differs.
import { readFileSync } from 'node:fs';

const SKIP = new Set(['00_meta', '33_activity']);
// Sections a lockdown (restore_copy_lockdown.sql) changes by design.
const LOCKDOWN_SENSITIVE = new Set(['01_write_exposure_OPEN_or_CONDITIONAL', '02_write_exposure_summary',
  '03_sequences_usable_by_api_roles', '12_app_rpcs', '13_all_public_functions', '14_rls_and_table_grants']);

function parseCsv(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length >= 2 && r[0] !== 'section' && r[0] !== 'dataset');
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical).map((v) => JSON.stringify(v)).sort().map((v) => JSON.parse(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  return value;
}

function load(path) {
  const map = new Map();
  for (const [section, ...rest] of parseCsv(readFileSync(path, 'utf8').replace(/^﻿/, ''))) {
    if (rest.length > 1) { map.set(section, rest.map((v) => (v === 'null' ? '' : v)).join(' | ')); continue; } // fingerprint row
    let parsed; try { parsed = JSON.parse(rest[0]); } catch { parsed = rest[0]; }
    map.set(section, JSON.stringify(canonical(parsed)));
  }
  return map;
}

const [a, b] = process.argv.slice(2);
if (!a || !b) { console.error('usage: node scripts/compare-state-check.mjs <base.csv> <other.csv>'); process.exit(2); }
const left = load(a); const right = load(b);
let diffs = 0;
for (const section of [...new Set([...left.keys(), ...right.keys()])].sort()) {
  if (SKIP.has(section)) continue;
  const same = left.get(section) === right.get(section);
  if (!same) diffs++;
  const note = !same && LOCKDOWN_SENSITIVE.has(section) ? '  (expected to differ only if one side was locked down)' : '';
  console.log(`${same ? 'SAME' : 'DIFF'}  ${section}${note}`);
  if (!same) {
    console.log(`      base : ${(left.get(section) ?? '<missing>').slice(0, 300)}`);
    console.log(`      other: ${(right.get(section) ?? '<missing>').slice(0, 300)}`);
  }
}
console.log(diffs ? `\n${diffs} section(s) differ` : '\nall compared sections identical');
process.exit(diffs ? 1 : 0);
