// Starts / stops the LOCAL Supabase stack with Mailpit published on 127.0.0.1 only.
//
// The Supabase CLI publishes every port on 0.0.0.0 and has no bind option, so
// the CLI's own Mailpit is excluded (`supabase start -x mailpit`) and the same
// image is run here instead:
//   * same container name + network alias "inbucket" on the Supabase network,
//     so GoTrue (GOTRUE_SMTP_HOST=supabase_inbucket_<project>:1025) keeps working
//   * host ports 127.0.0.1:54324 (Web UI) and 127.0.0.1:54325 (SMTP) only
//
// Usage: node scripts/local-supabase.mjs start | stop | status
// Never talks to the hosted Supabase project.
import { spawnSync } from 'node:child_process';

const PROJECT = 'anandayoga-app';
const NETWORK = `supabase_network_${PROJECT}`;
const MAILPIT = `supabase_inbucket_${PROJECT}`;
const IMAGE = 'public.ecr.aws/supabase/mailpit:v1.31.3';
const LABEL = 'anandayoga.local-mailpit=true';

function run(cmd, args, { allowFail = false, quiet = false } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' && cmd === 'npx' });
  if (!quiet && r.stdout) process.stdout.write(r.stdout.split('\n').filter((l) => !/key|secret|jwt|token|password/i.test(l)).join('\n'));
  if (r.status !== 0 && !allowFail) {
    process.stderr.write((r.stderr || '').split('\n').filter((l) => !/key|secret|jwt|token|password/i.test(l)).join('\n'));
    throw new Error(`${cmd} ${args.slice(0, 2).join(' ')} failed (${r.status})`);
  }
  return r;
}

const containerInfo = () => {
  const r = run('docker', ['inspect', MAILPIT, '--format', '{{index .Config.Labels "anandayoga.local-mailpit"}}|{{.State.Running}}'], { allowFail: true, quiet: true });
  if (r.status !== 0) return null;
  const [ours, running] = r.stdout.trim().split('|');
  return { ours: ours === 'true', running: running === 'true' };
};

function startMailpit() {
  const info = containerInfo();
  if (info && !info.ours) {
    throw new Error(`${MAILPIT} was created by the Supabase CLI (published on 0.0.0.0). Run "node scripts/local-supabase.mjs stop" first.`);
  }
  if (info?.ours && info.running) return;
  if (info?.ours) run('docker', ['rm', '-f', MAILPIT], { quiet: true });
  run('docker', ['run', '-d', '--name', MAILPIT, '--label', LABEL, '--restart', 'unless-stopped',
    '--network', NETWORK, '--network-alias', 'inbucket',
    '-p', '127.0.0.1:54324:8025', '-p', '127.0.0.1:54325:1025',
    '-e', 'MP_SMTP_DISABLE_RDNS=true', IMAGE], { quiet: true });
}

function status() {
  const r = run('docker', ['ps', '--filter', `name=${MAILPIT}`, '--format', '{{.Names}}  {{.Ports}}'], { quiet: true });
  console.log(r.stdout.trim() || `${MAILPIT}: not running`);
}

const cmd = process.argv[2];
if (cmd === 'start') {
  const info = containerInfo();
  if (info && !info.ours) run('docker', ['rm', '-f', MAILPIT], { quiet: true }); // leftover CLI Mailpit on 0.0.0.0
  run('npx', ['supabase', 'start', '-x', 'mailpit']);
  startMailpit();
  status();
} else if (cmd === 'stop') {
  run('docker', ['rm', '-f', MAILPIT], { allowFail: true, quiet: true });
  run('npx', ['supabase', 'stop']);
} else if (cmd === 'status') {
  status();
} else {
  console.error('Usage: node scripts/local-supabase.mjs start | stop | status');
  process.exit(1);
}
