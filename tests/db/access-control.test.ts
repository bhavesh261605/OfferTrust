import { describe, expect, it } from 'vitest';
import {
  addHrMember, completeProcessing, createUser, createVerifiedCompany, expectDbError, query, rpc, superQuery, uploadDocument,
} from './helpers';

describe('authentication context and role assignment', () => {
  it('provisions a profile with the requested self-service role', async () => {
    const hr = await createUser('hr');
    const [profile] = await query<{ role: string; status: string }>(hr, 'select role, status from public.profiles where id = $1', [hr.id]);
    expect(profile).toEqual({ role: 'hr', status: 'active' });
  });

  it('never grants the moderator role from sign-up metadata', async () => {
    const id = crypto.randomUUID();
    await superQuery(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, '{"requested_role":"moderator"}')`, [id, `${id}@example.test`]);
    const [profile] = await superQuery<{ role: string }>('select role from public.profiles where id = $1', [id]);
    expect(profile?.role).toBe('candidate');
  });

  it('prevents users from escalating their own role or status', async () => {
    const candidate = await createUser('candidate');
    await expectDbError(query(candidate, `update public.profiles set role = 'moderator' where id = $1`, [candidate.id]), '42501');
    await expectDbError(query(candidate, `update public.profiles set status = 'active' where id = $1`, [candidate.id]), '42501');
    const updated = await query(candidate, `update public.profiles set full_name = 'Renamed' where id = $1 returning full_name`, [candidate.id]);
    expect(updated).toHaveLength(1);
  });

  it('records account creation in the audit log', async () => {
    const candidate = await createUser('candidate');
    const rows = await superQuery(`select 1 from public.audit_logs where action = 'account.created' and resource_id = $1`, [candidate.id]);
    expect(rows).toHaveLength(1);
  });

  it('blocks service-only functions for signed-in users and anonymous callers', async () => {
    const candidate = await createUser('candidate');
    await expectDbError(rpc(candidate, 'admin_set_user_role', { p_user_id: candidate.id, p_role: 'moderator' }), '42501');
    await expectDbError(
      rpc(candidate, 'register_offer_document', {
        p_owner: candidate.id, p_document_id: crypto.randomUUID(), p_storage_path: `${candidate.id}/x.pdf`,
        p_filename: 'x.pdf', p_mime_type: 'application/pdf', p_size_bytes: 10, p_sha256: 'a'.repeat(64),
      }),
      '42501',
    );
    await expectDbError(rpc('anon', 'get_my_metrics'), '42501');
  });
});

describe('candidate data isolation', () => {
  it('Candidate A cannot read Candidate B documents, extractions or fingerprints', async () => {
    const a = await createUser('candidate');
    const b = await createUser('candidate');
    const docB = await uploadDocument(b);
    await completeProcessing(docB, { candidate_name: 'Candidate B', annual_ctc: 1500000 });

    expect(await query(a, 'select id from public.offer_documents where id = $1', [docB])).toHaveLength(0);
    expect(await query(a, 'select id from public.extracted_offer_details where document_id = $1', [docB])).toHaveLength(0);
    expect(await query(a, 'select document_id from public.document_fingerprints where document_id = $1', [docB])).toHaveLength(0);
    expect(await query(a, 'select id from public.verification_results where document_id = $1', [docB])).toHaveLength(0);
    expect(await query(b, 'select id from public.offer_documents where id = $1', [docB])).toHaveLength(1);
  });

  it('Candidate A cannot correct or request verification for Candidate B documents', async () => {
    const a = await createUser('candidate');
    const b = await createUser('candidate');
    const docB = await uploadDocument(b);
    await completeProcessing(docB, { candidate_name: 'Candidate B' });
    await expectDbError(rpc(a, 'correct_extracted_details', { p_document_id: docB, p_changes: { annual_ctc: 1 } }), 'OT404');
  });

  it('Candidate A cannot read Candidate B compensation or insert records for B', async () => {
    const a = await createUser('candidate');
    const b = await createUser('candidate');
    await query(b, `insert into public.compensation_records (candidate_id, label, company_name, job_title) values ($1, 'Mine', 'Acme', 'Engineer')`, [b.id]);
    expect(await query(a, 'select id from public.compensation_records where candidate_id = $1', [b.id])).toHaveLength(0);
    await expectDbError(
      query(a, `insert into public.compensation_records (candidate_id, label, company_name, job_title) values ($1, 'Spoof', 'Acme', 'Engineer')`, [b.id]),
      '42501',
    );
  });

  it('notifications are private to their recipient', async () => {
    const a = await createUser('candidate');
    const b = await createUser('candidate');
    await superQuery(`insert into public.notifications (user_id, kind, title) values ($1, 'test', 'Private')`, [b.id]);
    expect(await query(a, 'select id from public.notifications where user_id = $1', [b.id])).toHaveLength(0);
    const changed = await query(a, `update public.notifications set read_at = now() where user_id = $1 returning id`, [b.id]);
    expect(changed).toHaveLength(0);
  });
});

describe('company isolation', () => {
  it('Company A cannot read Company B private records', async () => {
    const moderator = await createUser('moderator');
    const companyA = await createVerifiedCompany(moderator);
    const companyB = await createVerifiedCompany(moderator);
    await rpc(companyB.admin, 'issue_offer_reference', {
      p_company_id: companyB.companyId, p_candidate_name: 'Priya Sharma', p_candidate_email: 'priya@example.test',
      p_job_title: 'Engineer', p_issue_date: '2026-11-01',
    });

    expect(await query(companyA.admin, 'select id from public.offer_references where company_id = $1', [companyB.companyId])).toHaveLength(0);
    expect(await query(companyA.admin, 'select id from public.company_verification_requests where company_id = $1', [companyB.companyId])).toHaveLength(0);
    await expectDbError(
      rpc(companyA.admin, 'issue_offer_reference', {
        p_company_id: companyB.companyId, p_candidate_name: 'X Y', p_candidate_email: 'x@example.test',
        p_job_title: 'Engineer', p_issue_date: '2026-11-01',
      }),
      'OT403',
    );
    const updated = await query(companyA.admin, `update public.companies set name = 'Hijacked' where id = $1 returning id`, [companyB.companyId]);
    expect(updated).toHaveLength(0);
  });

  it('company admins cannot change their own verification status', async () => {
    const admin = await createUser('company_admin');
    const companyId = await rpc<string>(admin, 'register_company', { p_name: 'Self Verify Ltd', p_email_domain: `self-${Date.now()}.example` });
    await expectDbError(query(admin, `update public.companies set verification_status = 'verified' where id = $1`, [companyId]), '42501');
    const [company] = await superQuery<{ verification_status: string }>('select verification_status from public.companies where id = $1', [companyId]);
    expect(company?.verification_status).toBe('unverified');
  });

  it('HR cannot request consent until a verified company approves their membership', async () => {
    const moderator = await createUser('moderator');
    const company = await createVerifiedCompany(moderator);
    const candidate = await createUser('candidate');
    const hr = await createUser('hr');
    await expectDbError(
      rpc(hr, 'create_consent_request', {
        p_company_id: company.companyId, p_candidate_email: candidate.email, p_fields: ['total_ctc'],
        p_purpose: 'Offer benchmarking for a senior role', p_duration_days: 7,
      }),
      'OT403',
    );
    const member = await addHrMember(company.admin, company.companyId);
    const requestId = await rpc<string>(member, 'create_consent_request', {
      p_company_id: company.companyId, p_candidate_email: candidate.email, p_fields: ['total_ctc'],
      p_purpose: 'Offer benchmarking for a senior role', p_duration_days: 7,
    });
    expect(requestId).toBeTruthy();
  });
});

describe('moderator-only operations', () => {
  it('normal users cannot invoke moderator actions', async () => {
    const candidate = await createUser('candidate');
    const companyAdmin = await createUser('company_admin');
    const hr = await createUser('hr');
    for (const actor of [candidate, companyAdmin, hr]) {
      await expectDbError(rpc(actor, 'get_admin_metrics'), 'OT403');
      await expectDbError(rpc(actor, 'set_account_status', { p_user_id: candidate.id, p_status: 'suspended', p_reason: 'x'.repeat(30) }), 'OT403');
      await expectDbError(rpc(actor, 'transition_fraud_case', { p_report_id: crypto.randomUUID(), p_to_status: 'closed', p_reason: 'x'.repeat(30) }), 'OT403');
    }
    expect(await query(candidate, 'select id from public.audit_logs where actor_id <> $1', [candidate.id])).toHaveLength(0);
  });

  it('moderators can read metrics computed from live data', async () => {
    const moderator = await createUser('moderator');
    const metrics = await rpc<Record<string, unknown>>(moderator, 'get_admin_metrics');
    const [{ count }] = (await superQuery<{ count: string }>('select count(*) from public.profiles')) as [{ count: string }];
    expect(metrics.totalUsers).toBe(Number(count));
  });

  it('suspended users lose access immediately', async () => {
    const moderator = await createUser('moderator');
    const candidate = await createUser('candidate');
    const doc = await uploadDocument(candidate);
    await rpc(moderator, 'set_account_status', { p_user_id: candidate.id, p_status: 'suspended', p_reason: 'Repeated submission of altered documents.' });
    expect(await query(candidate, 'select id from public.offer_documents where id = $1', [doc])).toHaveLength(0);
    await expectDbError(rpc(candidate, 'correct_extracted_details', { p_document_id: doc, p_changes: { annual_ctc: 1 } }), 'OT403');
    const own = await query(candidate, 'select status from public.profiles where id = $1', [candidate.id]);
    expect(own).toEqual([{ status: 'suspended' }]);
  });

  it('moderators cannot suspend themselves or other moderators', async () => {
    const m1 = await createUser('moderator');
    const m2 = await createUser('moderator');
    await expectDbError(rpc(m1, 'set_account_status', { p_user_id: m1.id, p_status: 'suspended', p_reason: 'x'.repeat(30) }), 'OT409');
    await expectDbError(rpc(m1, 'set_account_status', { p_user_id: m2.id, p_status: 'suspended', p_reason: 'x'.repeat(30) }), 'OT403');
  });
});

describe('audit trail', () => {
  it('is append-only even for the service role and the table owner', async () => {
    await expectDbError(superQuery(`update public.audit_logs set action = 'tampered.event'`), 'OT403');
    await expectDbError(superQuery('delete from public.audit_logs'), 'OT403');
    await expectDbError(query('service', 'delete from public.audit_logs'), 'OT403');
  });

  it('cannot be written directly by API roles', async () => {
    const candidate = await createUser('candidate');
    await expectDbError(
      query(candidate, `insert into public.audit_logs (actor_id, action, resource_type) values ($1, 'fake.event', 'x')`, [candidate.id]),
      '42501',
    );
  });

  it('rate limits sensitive operations', async () => {
    const moderator = await createUser('moderator');
    const company = await createVerifiedCompany(moderator);
    const hr = await addHrMember(company.admin, company.companyId);
    for (let i = 0; i < 20; i += 1) {
      await rpc(hr, 'create_reference_check', {
        p_company_id: company.companyId, p_offer_reference: `OFR-RATE${i}`, p_candidate_email: `c${i}@example.test`,
      });
    }
    await expectDbError(
      rpc(hr, 'create_reference_check', { p_company_id: company.companyId, p_offer_reference: 'OFR-RATE99', p_candidate_email: 'z@example.test' }),
      'OT429',
    );
  });
});
