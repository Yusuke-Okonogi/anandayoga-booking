// Writes .env.local for the LOCAL Supabase stack. Never prints secret values.
// Usage: npx supabase status -o env | node scripts/write-local-env.mjs
// Reads the cloud backup only to carry over MICROCMS_API_KEY (read-only news API).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const parse = (text) => Object.fromEntries(
  text.split(/\r?\n/).map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);

const stdin = readFileSync(0, 'utf8');
const status = parse(stdin);
const backupPath = '.env.local.cloud-backup-20261117';
const backup = existsSync(backupPath) ? parse(readFileSync(backupPath, 'utf8')) : {};
const current = existsSync('.env.local') ? parse(readFileSync('.env.local', 'utf8')) : {};

const apiUrl = status.API_URL;
const anon = status.ANON_KEY || status.PUBLISHABLE_KEY;
const service = status.SERVICE_ROLE_KEY || status.SECRET_KEY;
if (!apiUrl || !anon || !service) {
  console.error('supabase status output is missing API_URL / ANON_KEY / SERVICE_ROLE_KEY; keys found:', Object.keys(status).join(','));
  process.exit(1);
}
const url = new URL(apiUrl);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
  console.error('Refusing: API_URL is not a loopback address');
  process.exit(1);
}

const secret = () => randomBytes(18).toString('base64url');
const lines = [
  '# LOCAL Supabase only. Cloud settings are kept in .env.local.cloud-backup-20261117',
  `NEXT_PUBLIC_SUPABASE_URL=${apiUrl}`,
  `SUPABASE_URL=${apiUrl}`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
  `SUPABASE_SERVICE_ROLE_KEY=${service}`,
  'NEXT_PUBLIC_APP_URL=http://127.0.0.1:3000',
  '',
  '# Mail goes to the local Mailpit only (http://127.0.0.1:54324); nothing leaves the machine.',
  'SMTP_TRANSPORT_MODE=local-smtp',
  'SMTP_HOST=127.0.0.1',
  'SMTP_PORT=54325',
  'SMTP_USER=noreply@example.test',
  'ADMIN_EMAIL=admin@example.test',
  '',
  '# LINE and Google Calendar are intentionally not configured locally.',
  '',
  '# Development users (local only).',
  'DEV_ADMIN_EMAIL=dev-admin@example.test',
  `DEV_ADMIN_PASSWORD=${current.DEV_ADMIN_PASSWORD || secret()}`,
  'DEV_MEMBER_EMAIL=dev-member@example.test',
  `DEV_MEMBER_PASSWORD=${current.DEV_MEMBER_PASSWORD || secret()}`,
  '',
  '# HMAC key for visitor verification codes (local only)',
  `VISITOR_CODE_SECRET=${current.VISITOR_CODE_SECRET || randomBytes(32).toString('base64url')}`,
];
if (backup.MICROCMS_API_KEY) lines.push('', '# Read-only public news API', `MICROCMS_API_KEY=${backup.MICROCMS_API_KEY}`);
writeFileSync('.env.local', lines.join('\n') + '\n');
console.log('.env.local written for', url.origin, '(values not shown)');
