import { existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Never reset a database, contact a hosted project or overwrite an existing environment.
if (existsSync('.env.local')) {
  console.error('.env.local already exists. Preserve it; follow START-HERE.md to update configuration manually.');
  process.exit(1);
}
function run(command, args, capture = false) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, stdio: capture ? 'pipe' : 'inherit' });
  if (result.error || result.status !== 0) {
    console.error(`${command} failed. Install Docker Desktop and the Supabase CLI, then ensure Docker is running.`);
    process.exit(1);
  }
  return result.stdout;
}
run('docker', ['info'], true);
run('supabase', ['start'], true);
run('supabase', ['migration', 'up', '--local'], true);
const raw = JSON.parse(run('supabase', ['status', '-o', 'json'], true));
const config = raw.env ?? raw;
if (!config.API_URL || !config.ANON_KEY || !config.SERVICE_ROLE_KEY) {
  throw new Error('Supabase did not return the expected connection fields. Follow START-HERE.md for manual setup.');
}
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.API_URL).hostname)) {
  throw new Error('Local setup refused a non-local backend.');
}
const values = {
  NEXT_PUBLIC_SUPABASE_URL: config.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: config.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: config.SERVICE_ROLE_KEY,
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  OCR_IMAGE_PROVIDER: 'tesseract',
};
writeFileSync('.env.local', Object.entries(values).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
console.log('Local backend configured. Credentials were written only to ignored .env.local.');
console.log('Next: npm run seed, then npm run dev. Save the demo password printed by the seed script.');
