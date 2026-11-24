// Checks that the Data API (PostgREST REST + GraphQL) of the RESTORED TEST
// COPY is unavailable. A non-200 status alone is NOT enough: PostgREST
// answers 401/403/404 with its own error bodies while it is still serving.
//
//   $env:COPY_URL = "https://<copy-ref>.supabase.co"
//   $env:COPY_ANON_KEY = Read-Host -MaskInput "COPY anon key"
//   node scripts/check-copy-api-closed.mjs
//
// Verdict per endpoint:
//   SERVING          PostgREST / pg_graphql answered (any status) -> Data API is ON
//   NOT SERVING      gateway answered without any PostgREST / GraphQL signature
//   SERVING-DENIED   PostgREST answered but refused (42501): API on, data closed
//                    (expected after restore_copy_lockdown.sql)
//   NETWORK ERROR    no answer (retry)
// Final line: DATA API UNAVAILABLE only when every endpoint is NOT SERVING.
// This must be combined with the dashboard showing the Data API as disabled.
// The key is sent only to COPY_URL and is never printed.
const base = (process.env.COPY_URL || '').replace(/\/+$/, '');
const key = process.env.COPY_ANON_KEY || '';
const localTest = process.env.COPY_CHECK_LOCAL_TEST === '1' && /^http:\/\/127\.0\.0\.1:\d+(\/[\w-]+)?$/.test(base);
if (!localTest && !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(base)) {
  console.error('COPY_URL must look like https://<20-char-ref>.supabase.co'); process.exit(2);
}
if (process.env.PROD_REF && base.includes(process.env.PROD_REF)) {
  console.error('COPY_URL points at the production project - aborting'); process.exit(2);
}
if (!key) { console.error('COPY_ANON_KEY is empty'); process.exit(2); }

// Signatures of a live PostgREST / pg_graphql behind the gateway.
const SERVING_PATTERNS = [/"code"\s*:\s*"PGRST/i, /"code"\s*:\s*"42501"/, /"code"\s*:\s*"42P01"/, /"swagger"\s*:/i,
  /"openapi"\s*:/i, /"hint"\s*:/i, /"details"\s*:/i, /^\s*\[/, /"data"\s*:/, /"__typename"/, /graphql/i];
const SERVING_HEADERS = ['content-profile', 'content-range', 'preference-applied'];

const checks = [
  { name: 'REST root (OpenAPI)', method: 'GET', path: '/rest/v1/' },
  { name: 'REST table', method: 'GET', path: '/rest/v1/lessons?select=id&limit=1' },
  { name: 'GraphQL', method: 'POST', path: '/graphql/v1', body: JSON.stringify({ query: '{ __typename }' }) },
];

let allClosed = true;
let tableData = false;
for (const c of checks) {
  let verdict; let status = '-'; let snippet = '';
  try {
    const res = await fetch(base + c.path, {
      method: c.method, body: c.body, redirect: 'manual',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    });
    status = res.status;
    const text = (await res.text()).slice(0, 2000);
    snippet = text.replace(/\s+/g, ' ').slice(0, 160);
    const headerHit = SERVING_HEADERS.find((h) => res.headers.has(h));
    const bodyHit = SERVING_PATTERNS.find((p) => p.test(text));
    verdict = res.ok || headerHit || bodyHit ? 'SERVING' : 'NOT SERVING';
    if (verdict === 'SERVING' && !res.ok && /"code"\s*:\s*"42501"/.test(text)) verdict = 'SERVING-DENIED';
    if (verdict === 'SERVING') snippet += `  [signal: ${res.ok ? `HTTP ${status}` : headerHit ? `header ${headerHit}` : bodyHit}]`;
    if (c.name === 'REST table' && res.ok) tableData = true;
  } catch (e) {
    verdict = 'NETWORK ERROR'; snippet = String(e.message).slice(0, 120);
    if (c.name === 'REST table') tableData = true; // not proven closed
  }
  if (verdict !== 'NOT SERVING') allClosed = false;
  console.log(`${verdict.padEnd(13)} ${String(status).padEnd(4)} ${c.name}: ${snippet}`);
}
console.log(allClosed
  ? '\nDATA API UNAVAILABLE (also confirm the dashboard shows the Data API disabled)'
  : tableData
    ? '\nDATA API REACHABLE AND TABLE DATA RETURNED (or unknown) - run restore_copy_marker.sql + restore_copy_lockdown.sql now'
    : '\nDATA API REACHABLE, TABLE READS DENIED (lockdown effective) - keep the Data API switched off when possible');
process.exit(allClosed ? 0 : 1);
