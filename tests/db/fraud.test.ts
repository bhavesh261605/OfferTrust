import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FRAUD_CASE_STATUSES, canTransitionCase } from '@/lib/domain/fraud-workflow';
import {
  completeProcessing, createUser, createVerifiedCompany, expectDbError, fakeSha, query, rpc, superQuery, uploadDocument, type TestUser,
} from './helpers';

async function attachEvidence(actor: TestUser, reportId: string): Promise<string> {
  const evidenceId = randomUUID();
  await rpc('service', 'register_fraud_evidence', {
    p_actor: actor.id, p_report_id: reportId, p_evidence_id: evidenceId, p_storage_path: `${reportId}/${evidenceId}.png`,
    p_filename: 'screenshot.png', p_mime_type: 'image/png', p_size_bytes: 2048, p_sha256: fakeSha(evidenceId), p_description: 'Recruiter chat',
  });
  return evidenceId;
}

async function openCase() {
  const moderator = await createUser('moderator');
  const appealModerator = await createUser('moderator');
  const company = await createVerifiedCompany(moderator);
  const reporter = await createUser('candidate', 'Reporter');
  const doc = await uploadDocument(reporter);
  await completeProcessing(doc, { candidate_name: 'Reporter', company_name: 'Fake Corp', annual_ctc: 900000 }, 'high');
  const report = await rpc<{ id: string; caseNumber: string }>(reporter, 'submit_fraud_report', {
    p_entity_type: 'offer_document', p_entity_reference: 'Offer from fake-careers domain',
    p_category: 'fake_offer_letter', p_title: 'Suspicious offer letter',
    p_description: 'Recruiter asked for a refundable security deposit before onboarding.',
    p_related_document_id: doc, p_related_company_id: company.companyId,
  });
  return { moderator, appealModerator, company, reporter, doc, report };
}

describe('Scenario 6: fraud reporting and investigation', () => {
  it('assigns a case number and records the submission', async () => {
    const { report, reporter, moderator } = await openCase();
    expect(report.caseNumber).toMatch(/^OT-\d{4}-\d{6}$/);
    const [row] = await query<{ status: string }>(reporter, 'select status from public.fraud_reports where id = $1', [report.id]);
    expect(row?.status).toBe('submitted');
    expect(await query(moderator, 'select id from public.fraud_reports where id = $1', [report.id])).toHaveLength(1);
  });

  it('withholds case details and reporter identity from unrelated users and company parties', async () => {
    const { report, company } = await openCase();
    const stranger = await createUser('candidate');
    expect(await query(stranger, 'select id from public.fraud_reports where id = $1', [report.id])).toHaveLength(0);
    expect(await query(company.admin, 'select id from public.fraud_reports where id = $1', [report.id])).toHaveLength(0);
    expect(await rpc(company.admin, 'get_company_cases', { p_company_id: company.companyId })).toEqual([]);
  });

  it('moderator investigates: evidence, request more evidence, party response, decision', async () => {
    const { report, reporter, moderator, company } = await openCase();
    await attachEvidence(reporter, report.id);
    await rpc(moderator, 'assign_fraud_case', { p_report_id: report.id, p_moderator_id: moderator.id });

    const companyCases = await rpc<Array<Record<string, unknown>>>(company.admin, 'get_company_cases', { p_company_id: company.companyId });
    expect(companyCases).toHaveLength(1);
    expect(JSON.stringify(companyCases)).not.toContain(reporter.id);

    await rpc(moderator, 'transition_fraud_case', { p_report_id: report.id, p_to_status: 'additional_evidence_required', p_reason: 'Please upload the payment request.' });
    await attachEvidence(reporter, report.id);
    const [afterEvidence] = await query<{ status: string }>(moderator, 'select status from public.fraud_reports where id = $1', [report.id]);
    expect(afterEvidence?.status).toBe('under_review');

    await rpc(company.admin, 'respond_to_fraud_case', { p_report_id: report.id, p_response: 'This domain is not ours; we never issued this letter.' });
    await rpc(moderator, 'add_case_note', { p_report_id: report.id, p_note: 'Domain registered last week.', p_visibility: 'internal' });

    await expectDbError(rpc(moderator, 'transition_fraud_case', { p_report_id: report.id, p_to_status: 'substantiated', p_reason: 'short' }), 'OT422');
    await rpc(moderator, 'transition_fraud_case', {
      p_report_id: report.id, p_to_status: 'substantiated', p_reason: 'Evidence shows deposit demand and a domain not owned by the company.',
    });

    const reporterTimeline = await query<{ action: string; notes: string }>(reporter, 'select action, notes from public.fraud_investigations where report_id = $1 order by created_at', [report.id]);
    expect(reporterTimeline.map((e) => e.action)).toContain('party_response');
    expect(reporterTimeline.some((e) => e.notes === 'Domain registered last week.')).toBe(false);
    const moderatorTimeline = await query(moderator, 'select action from public.fraud_investigations where report_id = $1', [report.id]);
    expect(moderatorTimeline.length).toBeGreaterThan(reporterTimeline.length);
  });

  it('cannot substantiate without evidence and rejects invalid transitions', async () => {
    const moderator = await createUser('moderator');
    const reporter = await createUser('hr');
    const report = await rpc<{ id: string }>(reporter, 'submit_fraud_report', {
      p_entity_type: 'recruiter', p_entity_reference: 'Recruiter alias on messaging app', p_category: 'fake_recruiter',
      p_title: 'Fake recruiter', p_description: 'Claims to hire for many companies and requests fees.',
    });
    await expectDbError(rpc(moderator, 'transition_fraud_case', { p_report_id: report.id, p_to_status: 'substantiated', p_reason: 'x'.repeat(25) }), 'OT409');
    await rpc(moderator, 'transition_fraud_case', { p_report_id: report.id, p_to_status: 'under_review', p_reason: 'Starting the review now.' });
    await expectDbError(rpc(moderator, 'transition_fraud_case', { p_report_id: report.id, p_to_status: 'substantiated', p_reason: 'x'.repeat(25) }), 'OT409');
    await expectDbError(rpc(moderator, 'transition_fraud_case', { p_report_id: report.id, p_to_status: 'appealed', p_reason: 'x'.repeat(25) }), 'OT422');
  });

  it('only reporters (or moderators) can add evidence to a case', async () => {
    const { report } = await openCase();
    const stranger = await createUser('candidate');
    await expectDbError(attachEvidence(stranger, report.id), 'OT404');
  });

  it('reporters cannot attach documents they do not own', async () => {
    const owner = await createUser('candidate');
    const other = await createUser('candidate');
    const doc = await uploadDocument(owner);
    await expectDbError(rpc(other, 'submit_fraud_report', {
      p_entity_type: 'offer_document', p_entity_reference: 'Someone else’s offer', p_category: 'fake_offer_letter',
      p_title: 'Attach foreign doc', p_description: 'Attempting to attach another user’s document.', p_related_document_id: doc,
    }), 'OT403');
  });
});

describe('Scenario 7: verified fraud registry', () => {
  async function substantiated() {
    const ctx = await openCase();
    const evidenceId = await attachEvidence(ctx.reporter, ctx.report.id);
    await rpc(ctx.moderator, 'assign_fraud_case', { p_report_id: ctx.report.id, p_moderator_id: ctx.moderator.id });
    await rpc(ctx.moderator, 'transition_fraud_case', { p_report_id: ctx.report.id, p_to_status: 'substantiated', p_reason: 'Evidence confirms impersonation of the company.' });
    return { ...ctx, evidenceId };
  }

  it('publishes only substantiated findings, with evidence references, readable anonymously', async () => {
    const ctx = await substantiated();
    const registryId = await rpc<string>(ctx.moderator, 'publish_registry_entry', {
      p_report_id: ctx.report.id, p_public_entity_reference: 'fake-careers-example.com',
      p_finding_summary: 'Offer letters sent from this domain impersonate a verified employer and request deposits.',
      p_evidence_ids: [ctx.evidenceId],
    });
    const rows = await query<{ case_number: string; evidence_references: string[]; appeal_status: string; decision: string }>(
      'anon', 'select case_number, evidence_references, appeal_status, decision from public.fraud_registry where id = $1', [registryId],
    );
    expect(rows[0]).toMatchObject({ case_number: ctx.report.caseNumber, appeal_status: 'none', decision: 'substantiated' });
    expect(rows[0]?.evidence_references.some((ref) => ref.startsWith('evidence-sha256:'))).toBe(true);
    expect(rows[0]?.evidence_references.some((ref) => ref.startsWith('document-sha256:'))).toBe(true);
  });

  it('rejects unsubstantiated cases even when inserted by the service role', async () => {
    const { report, moderator } = await openCase();
    await expectDbError(rpc(moderator, 'publish_registry_entry', {
      p_report_id: report.id, p_public_entity_reference: 'example.com', p_finding_summary: 'x'.repeat(30), p_evidence_ids: [],
    }), 'OT409');
    await expectDbError(query('service', `insert into public.fraud_registry (report_id, case_number, entity_type, public_entity_reference, category,
      finding_summary, evidence_references, investigated_at, reviewer_id) values ($1, 'X', 'company', 'example', 'fake_recruiter', $2, '{a}', now(), $3)`,
      [report.id, 'x'.repeat(30), moderator.id]), 'OT409');
  });

  it('blocks personal contact details in public registry text', async () => {
    const ctx = await substantiated();
    await expectDbError(rpc(ctx.moderator, 'publish_registry_entry', {
      p_report_id: ctx.report.id, p_public_entity_reference: 'recruiter.person@gmail.com',
      p_finding_summary: 'A sufficiently long finding summary for the registry.', p_evidence_ids: [ctx.evidenceId],
    }), 'OT422');
  });

  it('supports appeals reviewed by a different moderator, which can withdraw the entry', async () => {
    const ctx = await substantiated();
    const registryId = await rpc<string>(ctx.moderator, 'publish_registry_entry', {
      p_report_id: ctx.report.id, p_public_entity_reference: 'fake-careers-example.com',
      p_finding_summary: 'Offer letters sent from this domain impersonate a verified employer.', p_evidence_ids: [ctx.evidenceId],
    });
    await expectDbError(rpc(ctx.reporter, 'submit_fraud_appeal', { p_report_id: ctx.report.id, p_grounds: 'x'.repeat(30) }), 'OT403');
    const appealId = await rpc<string>(ctx.company.admin, 'submit_fraud_appeal', {
      p_report_id: ctx.report.id, p_grounds: 'The domain in question was registered by our former vendor with permission.',
    });
    const [underAppeal] = await query<{ status: string; appeal_status: string }>('anon', 'select status, appeal_status from public.fraud_registry where id = $1', [registryId]);
    expect(underAppeal).toEqual({ status: 'under_appeal', appeal_status: 'pending' });

    await expectDbError(rpc(ctx.moderator, 'decide_fraud_appeal', { p_appeal_id: appealId, p_overturn: true, p_reason: 'x'.repeat(30), p_new_status: 'unsubstantiated' }), 'OT403');
    await rpc(ctx.appealModerator, 'decide_fraud_appeal', {
      p_appeal_id: appealId, p_overturn: true, p_reason: 'Vendor authorisation letter verified with the company.', p_new_status: 'unsubstantiated',
    });
    expect(await query('anon', 'select id from public.fraud_registry where id = $1', [registryId])).toHaveLength(0);
    const [entry] = await superQuery<{ status: string; appeal_status: string }>('select status, appeal_status from public.fraud_registry where id = $1', [registryId]);
    expect(entry).toEqual({ status: 'withdrawn', appeal_status: 'decision_overturned' });
  });
});

describe('investigation state machine', () => {
  it('database transition table matches the TypeScript definition', async () => {
    for (const from of FRAUD_CASE_STATUSES) {
      for (const to of FRAUD_CASE_STATUSES) {
        const [row] = await superQuery<{ allowed: boolean }>('select private.fraud_transition_allowed($1, $2) as allowed', [from, to]);
        expect({ from, to, allowed: row?.allowed }).toEqual({ from, to, allowed: canTransitionCase(from, to) });
      }
    }
  });
});

describe('storage object policies', () => {
  it('private objects are readable only by authorised users', async () => {
    const moderator = await createUser('moderator');
    const owner = await createUser('candidate');
    const other = await createUser('candidate');
    const doc = await uploadDocument(owner, fakeSha(`storage-${owner.id}`));
    const [{ storage_path: path }] = (await superQuery<{ storage_path: string }>('select storage_path from public.offer_documents where id = $1', [doc])) as [{ storage_path: string }];
    await superQuery(`insert into storage.objects (bucket_id, name) values ('offer-documents', $1)`, [path]);

    const read = (actor: TestUser | 'anon') => query(actor, `select name from storage.objects where bucket_id = 'offer-documents' and name = $1`, [path]);
    expect(await read(owner)).toHaveLength(1);
    expect(await read(other)).toHaveLength(0);
    expect(await read('anon')).toHaveLength(0);
    expect(await read(moderator)).toHaveLength(0);

    await completeProcessing(doc, { candidate_name: 'X' }, 'high');
    expect(await read(moderator)).toHaveLength(1);

    const buckets = await superQuery<{ id: string; public: boolean }>(`select id, public from storage.buckets order by id`);
    expect(buckets.every((bucket) => bucket.public === false)).toBe(true);
    await expectDbError(query(owner, `insert into storage.objects (bucket_id, name) values ('offer-documents', $1)`, [`${owner.id}/forged.pdf`]), '42501');
  });
});
