import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { afterAll } from 'vitest';
import { adminUrl, TEST_DATABASE } from './global-setup';

const pool = new Pool({ connectionString: process.env.OFFERTRUST_TEST_DB_URL ?? adminUrl(TEST_DATABASE), max: 4 });
afterAll(async () => {
  await pool.end();
});

export type Actor = { id: string } | 'anon' | 'service';

export interface TestUser {
  id: string;
  email: string;
}

async function withRole<T>(actor: Actor, body: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    if (actor === 'anon') {
      await client.query(`set local role anon`);
      await client.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
    } else if (actor === 'service') {
      await client.query(`set local role service_role`);
      await client.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
    } else {
      await client.query(`set local role authenticated`);
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: actor.id, role: 'authenticated' }),
      ]);
    }
    const result = await body(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

/** Runs SQL as the given actor (like a PostgREST request) and returns rows. */
export async function query<T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []): Promise<T[]> {
  return withRole(actor, async (client) => (await client.query(sql, params)).rows as T[]);
}

/** Calls a public function with named arguments as the given actor and returns its result. */
export async function rpc<T = unknown>(actor: Actor, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((key, i) => `${key} => $${i + 1}`).join(', ')}) as result`;
  const values = keys.map((key) => {
    const value = args[key];
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? JSON.stringify(value) : value;
  });
  const rows = await query<{ result: T }>(actor, sql, values);
  return rows[0]?.result as T;
}

/** Runs SQL as the database owner (setup / assertions that bypass RLS). */
export async function superQuery<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

export async function expectDbError(promise: Promise<unknown>, code: string, message?: RegExp): Promise<void> {
  try {
    await promise;
  } catch (error) {
    const err = error as { code?: string; message?: string };
    if (err.code !== code) throw new Error(`Expected SQLSTATE ${code} but got ${err.code}: ${err.message}`);
    if (message && !message.test(err.message ?? '')) throw new Error(`Unexpected message: ${err.message}`);
    return;
  }
  throw new Error(`Expected SQLSTATE ${code} but the call succeeded`);
}

const suffix = () => randomUUID().slice(0, 8);

export async function createUser(role: 'candidate' | 'hr' | 'company_admin' | 'moderator', name?: string): Promise<TestUser> {
  const id = randomUUID();
  const email = `${role}-${suffix()}@example.test`;
  await superQuery(
    `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now())`,
    [id, email, JSON.stringify({ full_name: name ?? `Test ${role}`, requested_role: role === 'moderator' ? 'candidate' : role })],
  );
  if (role === 'moderator') {
    await rpc('service', 'admin_set_user_role', { p_user_id: id, p_role: 'moderator' });
  }
  return { id, email };
}

/** Creates a company owned by a new admin and approves it through the real moderator flow. */
export async function createVerifiedCompany(moderator: TestUser, domain = `acme-${suffix()}.example`) {
  const admin = await createUser('company_admin', 'Company Admin');
  const companyId = await rpc<string>(admin, 'register_company', { p_name: `Company ${domain}`, p_email_domain: domain });
  const requestId = await rpc<string>('service', 'submit_company_verification', {
    p_actor: admin.id,
    p_company_id: companyId,
    p_statement: 'We are the registered employer and I am an authorised officer.',
  });
  await rpc(moderator, 'review_company_verification', {
    p_request_id: requestId,
    p_decision: 'approved',
    p_reason: 'Registration documents checked against the public registry.',
  });
  return { admin, companyId, domain };
}

export async function addHrMember(companyAdmin: TestUser, companyId: string): Promise<TestUser> {
  const hr = await createUser('hr', 'HR Member');
  const memberId = await rpc<string>(hr, 'request_company_membership', { p_company_id: companyId });
  await rpc(companyAdmin, 'decide_company_membership', { p_member_id: memberId, p_approve: true });
  return hr;
}

export function fakeSha(seed: string): string {
  return Buffer.from(seed.padEnd(32, '0').slice(0, 32)).toString('hex');
}

/** Registers a document through the trusted-backend function, as the upload route does. */
export async function uploadDocument(owner: TestUser, sha = fakeSha(randomUUID())): Promise<string> {
  const documentId = randomUUID();
  await rpc('service', 'register_offer_document', {
    p_owner: owner.id,
    p_document_id: documentId,
    p_storage_path: `${owner.id}/${documentId}.pdf`,
    p_filename: 'offer.pdf',
    p_mime_type: 'application/pdf',
    p_size_bytes: 1024,
    p_sha256: sha,
  });
  return documentId;
}

export async function completeProcessing(
  documentId: string,
  fields: Record<string, unknown>,
  riskLevel: 'low' | 'medium' | 'high' = 'low',
): Promise<void> {
  await rpc('service', 'start_document_processing', { p_document_id: documentId });
  await rpc('service', 'record_document_extraction', {
    p_document_id: documentId,
    p_provider: 'pdf-text',
    p_confidence: 95,
    p_fields: fields,
    p_text_sha256: null,
    p_minhash: null,
    p_lsh_bands: null,
  });
  await rpc('service', 'record_document_analysis', {
    p_document_id: documentId,
    p_engine_version: 'test',
    p_extraction_version: 1,
    p_risk_level: riskLevel,
    p_risk_score: riskLevel === 'high' ? 70 : 0,
    p_findings: '[]',
    p_company_id: null,
  });
}

export async function createCompensationRecord(candidate: TestUser): Promise<string> {
  const rows = await query<{ id: string }>(
    candidate,
    `insert into public.compensation_records (candidate_id, label, company_name, job_title, location, currency,
       total_ctc, fixed_compensation, variable_compensation, joining_bonus, annual_bonus)
     values ($1, 'Current offer', 'Acme', 'Engineer', 'Pune', 'INR', 1800000, 1500000, 300000, 100000, 50000)
     returning id`,
    [candidate.id],
  );
  return rows[0]!.id;
}
