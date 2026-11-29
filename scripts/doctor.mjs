import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

console.log(`OfferTrust preflight · Node ${process.version}`);
console.log('Recommended development runtime: Node 24.15+ (see .nvmrc).');
const dependencies = existsSync('node_modules/next/package.json');
console.log(`${dependencies ? 'OK' : 'MISSING'} dependencies${dependencies ? '' : ' — run npm ci'}`);
const names = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
const missing = names.filter((name) => !process.env[name] || process.env[name].includes('replace-with'));
if (missing.length) {
  console.log(`Backend not configured: ${missing.join(', ')}`);
  console.log('The landing page and /demo work without these values. Authentication, uploads and live registry need Supabase.');
} else {
  let valid = false;
  try { valid = ['http:', 'https:'].includes(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).protocol); } catch {}
  console.log(valid ? 'OK backend variables present (connection not tested)' : 'INVALID Supabase URL');
  if (!valid) process.exitCode = 1;
}
for (const command of ['docker', 'supabase']) {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', windowsHide: true });
  console.log(`${result.status === 0 ? 'OK' : 'MISSING'} ${command} (needed only for the local backend)`);
}
if (!dependencies) process.exitCode = 1;
