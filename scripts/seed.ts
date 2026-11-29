/**
 * Safe local demo setup. Creates fictional users and companies through the same database
 * functions the application uses (company registration, moderator review, membership
 * approval). Scenario actions — uploads, confirmations, consent, reports — are performed live
 * in the app (see README "Demo workflow") or by the Playwright suite.
 *
 * Usage: npm run seed   (reads .env.local)
 */
import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../src/types/database';
import { DEMO, DEMO_ACCOUNTS } from './demo-constants';

type Client = SupabaseClient<Database>;
type Role = 'candidate' | 'hr' | 'company_admin' | 'moderator';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  throw new Error('Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (see .env.example).');
}
const host = new URL(url).hostname;
if (!['localhost', '127.0.0.1'].includes(host) && process.env.ALLOW_REMOTE_SEED !== 'true') {
  throw new Error(`Refusing to seed non-local Supabase (${host}). Set ALLOW_REMOTE_SEED=true to override.`);
}

const password = process.env.DEMO_PASSWORD ?? `Demo-${randomBytes(9).toString('base64url')}1`;
const admin: Client = createClient<Database>(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const DEMO_USERS: Record<string, { email: string; name: string; role: Role }> = DEMO_ACCOUNTS;

type SuccessData<R> = R extends { error: null; data: infer D } ? D : never;

function check<R extends { data: unknown; error: { message: string } | null }>(label: string, result: R): SuccessData<R> {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data as SuccessData<R>;
}

async function ensureUser(key: string): Promise<string> {
  const user = DEMO_USERS[key]!;
  const created = await admin.auth.admin.createUser({
    email: user.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: user.name, requested_role: user.role === 'moderator' ? 'candidate' : user.role },
  });
  let id = created.data.user?.id;
  if (!id) {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    id = data.users.find((candidate) => candidate.email === user.email)?.id;
    if (!id) throw new Error(`Could not create ${user.email}: ${created.error?.message}`);
    check('reset password', await admin.auth.admin.updateUserById(id, { password }));
  }
  if (user.role === 'moderator') check('moderator role', await admin.rpc('admin_set_user_role', { p_user_id: id, p_role: 'moderator' }));
  return id;
}

async function signIn(key: string): Promise<Client> {
  const client = createClient<Database>(url!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } });
  check(`sign in ${key}`, await client.auth.signInWithPassword({ email: DEMO_USERS[key]!.email, password }));
  return client;
}

async function ensureCompany(adminKey: string, adminId: string, input: { name: string; domain: string; legalName: string; registration: string; city: string }, verifyWith?: Client): Promise<string> {
  const existing = check('find company', await admin.from('companies').select('id, verification_status').eq('email_domain', input.domain).maybeSingle());
  const client = await signIn(adminKey);
  const companyId = existing?.id ?? check('register company', await client.rpc('register_company', {
    p_name: input.name, p_email_domain: input.domain, p_legal_name: input.legalName, p_website: `https://www.${input.domain}`,
    p_registration_number: input.registration, p_industry: 'Technology', p_headquarters: input.city,
  }));
  if (existing?.verification_status === 'verified' || existing?.verification_status === 'pending') return companyId;
  const requestId = check('submit verification', await admin.rpc('submit_company_verification', {
    p_actor: adminId, p_company_id: companyId,
    p_statement: `I am an authorised officer of ${input.name}; registration ${input.registration} can be checked in the public company registry.`,
  }));
  if (verifyWith) {
    check('approve company', await verifyWith.rpc('review_company_verification', {
      p_request_id: requestId, p_decision: 'approved', p_reason: 'Registration number and domain ownership checked (demo).',
    }));
  }
  return companyId;
}

async function main(): Promise<void> {
  const ids: Record<string, string> = {};
  for (const key of Object.keys(DEMO_USERS)) ids[key] = await ensureUser(key);
  const anita = await signIn('anita');

  const northwind = await ensureCompany('rohan', ids.rohan!, {
    name: DEMO.companyName, domain: DEMO.companyDomain, legalName: DEMO.companyName, registration: 'DEMO-U72200PN2015PTC000123', city: 'Pune',
  }, anita);
  const fabrikam = await ensureCompany('meera', ids.meera!, {
    name: 'Fabrikam Systems Private Limited', domain: 'fabrikam.example', legalName: 'Fabrikam Systems Private Limited', registration: 'DEMO-U72900PN2019PTC000001', city: 'Bengaluru',
  }, anita);
  await ensureCompany('vikram', ids.vikram!, {
    name: 'Contoso Retail Limited', domain: 'contoso-retail.example', legalName: 'Contoso Retail Limited', registration: 'DEMO-L52100MH2010PLC000777', city: 'Mumbai',
  });

  // HR membership at Fabrikam, approved by its administrator.
  const membership = check('membership', await admin.from('company_members').select('id, status').eq('company_id', fabrikam).eq('user_id', ids.sana!).maybeSingle());
  if (!membership) {
    const sana = await signIn('sana');
    const memberId = check('request membership', await sana.rpc('request_company_membership', { p_company_id: fabrikam }));
    const meera = await signIn('meera');
    check('approve membership', await meera.rpc('decide_company_membership', { p_member_id: memberId, p_approve: true }));
  }

  // Offer references whose codes are printed on the demo offer letters (demo/documents).
  check('references', await admin.from('offer_references').upsert([
    { company_id: northwind, reference_code: DEMO.legitReference, candidate_name: 'Aarav Mehta', candidate_email: DEMO_USERS.aarav!.email,
      job_title: 'Senior Software Engineer', department: 'Platform Engineering', issue_date: '2026-11-02', annual_ctc: 2400000, currency: 'INR', issued_by: ids.rohan! },
    { company_id: northwind, reference_code: DEMO.imageReference, candidate_name: 'Isha Nair', candidate_email: DEMO_USERS.isha!.email,
      job_title: 'Data Analyst', department: 'Business Intelligence', issue_date: '2026-10-20', annual_ctc: 1400000, currency: 'INR', issued_by: ids.rohan! },
  ], { onConflict: 'reference_code', ignoreDuplicates: true }));

  console.warn('\nOfferTrust demo environment ready (fictional data).\n');
  console.warn(`Password for every demo account: ${password}\n`);
  for (const user of Object.values(DEMO_USERS)) console.warn(`  ${user.role.padEnd(14)} ${user.name.padEnd(18)} ${user.email}`);
  console.warn('\nDemo documents: demo/documents/. Follow "Demo workflow" in README.md.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
