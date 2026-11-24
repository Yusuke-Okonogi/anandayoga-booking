// Evaluates the CSV outputs of release-db.sh against the release criteria
// (docs/production-release-procedure.md). Prints verdicts, counts and table
// names only - never row contents.
//
//   node evaluate-release.mjs pre  <pre_state.csv>
//   node evaluate-release.mjs post <post_state.csv> <pre_fingerprint.csv> <post_fingerprint.csv> <post_audit.csv>
//
// Exit code 0 = every criterion passed, 1 = at least one FAIL, 2 = usage / unreadable input.
import { readFileSync } from 'node:fs';

function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0]);
}
const read = (p) => parseCsv(readFileSync(p, 'utf8').replace(/^﻿/, ''));
function loadState(p) {
  const rows = read(p);
  const si = rows[0].indexOf('section'); const ri = rows[0].indexOf('result');
  if (si < 0 || ri < 0) throw new Error(`${p}: not a prod_state_check.sql CSV`);
  return Object.fromEntries(rows.slice(1).map((r) => [r[si], JSON.parse(r[ri])]));
}
function loadFingerprint(p) {
  const rows = read(p);
  if (rows[0].join(',') !== 'dataset,rows,fingerprint') throw new Error(`${p}: not a prod_data_fingerprint.sql CSV`);
  return new Map(rows.slice(1).map(([d, n, fp]) => [d, { n, fp }]));
}

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: !!ok, detail });
const PUBLIC_READ = ['announcements', 'lessons', 'plans'];

function stateChecks(s, phase) {
  const markers = s['11_migration_markers'] ?? {};
  const vals = Object.values(markers);
  if (phase === 'pre') {
    check('11 migration markers: all false (nothing applied yet)', vals.length === 15 && vals.every((v) => v === false), `${vals.filter(Boolean).length}/${vals.length} present`);
  } else {
    check('11 migration markers: all true', vals.length === 15 && vals.every((v) => v === true), `${vals.filter(Boolean).length}/${vals.length} present`);
    const missing = Object.entries(s['12_app_rpcs'] ?? {}).filter(([, v]) => v === 'MISSING').map(([k]) => k);
    check('12 app RPCs: none MISSING', missing.length === 0, missing.join(' '));
  }
  const pre = s['32_preflight_must_be_zero'] ?? {};
  const ignore = (k) => k.startsWith('INFO_') || (phase === 'post' && k === 'release_objects_already_exist');
  const bad = Object.entries(pre).filter(([k, v]) => !ignore(k) && Number(v) !== 0).map(([k, v]) => `${k}=${v}`);
  check('32 integrity: all zero (INFO excluded)', Object.keys(pre).length > 0 && bad.length === 0, bad.join(' '));
  if (phase === 'post') check('32 release objects exist (5)', Number(pre.release_objects_already_exist) === 5, `found ${pre.release_objects_already_exist}`);

  // 02: anon may read the three public tables only; nobody gets an unconditional write
  const ex = s['02_write_exposure_summary'] ?? {};
  const issues = [];
  for (const [key, cmds] of Object.entries(ex)) {
    const [table, role] = key.split(' / ');
    const v = Object.fromEntries(cmds.split(', ').map((x) => x.split('=')));
    for (const cmd of ['INSERT', 'UPDATE', 'DELETE']) {
      if (role === 'anon' && v[cmd] !== 'BLOCKED') issues.push(`${table}/anon/${cmd}=${v[cmd]}`);
      if (role === 'authenticated' && v[cmd] === 'OPEN') issues.push(`${table}/authenticated/${cmd}=OPEN`);
    }
    if (role === 'anon') {
      const want = PUBLIC_READ.includes(table) ? 'OPEN' : 'BLOCKED';
      if (v.SELECT !== want) issues.push(`${table}/anon/SELECT=${v.SELECT} (want ${want})`);
    }
    if (phase === 'post' && role === 'authenticated' && ['profiles', 'reservations', 'user_tickets'].includes(table)) {
      if (v.SELECT !== 'CONDITIONAL') issues.push(`${table}/authenticated/SELECT=${v.SELECT} (want CONDITIONAL)`);
      for (const cmd of ['INSERT', 'UPDATE', 'DELETE']) if (v[cmd] !== 'BLOCKED') issues.push(`${table}/authenticated/${cmd}=${v[cmd]}`);
    }
  }
  check('02 write exposure: anon writes BLOCKED, anon reads only lessons/plans/announcements, no OPEN writes', Object.keys(ex).length > 0 && issues.length === 0, issues.join(' '));
  const idleTx = Object.entries(s['33_activity'] ?? {}).filter(([k]) => /idle in transaction/.test(k)).reduce((a, [, n]) => a + Number(n), 0);
  if (phase === 'pre') check('33 no session idle in transaction (would block the release locks)', idleTx === 0, `${idleTx} session(s)`);
  const c = s['30_row_counts'] ?? {};
  console.log(`row counts: ${Object.entries(c).sort().map(([k, v]) => `${k}=${v}`).join(' ')}`);
  const shape = s['31_data_shape'] ?? {};
  console.log(`booking window: lessons_future=${shape.lessons_future} reservations_on_future_lessons=${shape.reservations_on_future_lessons} latest_reservation_at=${shape.latest_reservation_at ?? '-'}`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'pre' && args.length === 1) {
    stateChecks(loadState(args[0]), 'pre');
  } else if (cmd === 'post' && args.length === 4) {
    const [stateP, fpA, fpB, auditP] = args;
    stateChecks(loadState(stateP), 'post');
    const a = loadFingerprint(fpA); const b = loadFingerprint(fpB);
    const names = [...new Set([...a.keys(), ...b.keys()])].sort();
    const diff = names.filter((n) => JSON.stringify(a.get(n)) !== JSON.stringify(b.get(n)));
    check(`data fingerprint: ${names.length} datasets identical before/after`, names.length === 9 && diff.length === 0,
      diff.map((n) => `${n}: rows ${a.get(n)?.n ?? '-'} -> ${b.get(n)?.n ?? '-'}`).join('; '));
    const audit = read(auditP);
    const first = audit[1] ?? [];
    check('privilege audit: first row PASS', first[1] === 'PASS', `${first[1] ?? '?'}: ${first[2] ?? ''}; ${Math.max(audit.length - 2, 0)} finding row(s)`);
  } else {
    console.error('usage: evaluate-release.mjs pre <state.csv> | post <state.csv> <pre_fp.csv> <post_fp.csv> <audit.csv>');
    process.exit(2);
  }
} catch (e) { console.error(`ERROR: ${e.message}`); process.exit(2); }

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\nRESULT: ${failed} criterion/criteria FAILED` : `\nRESULT: all ${results.length} criteria passed`);
process.exit(failed ? 1 : 0);
