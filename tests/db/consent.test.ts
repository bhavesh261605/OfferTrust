import { describe, expect, it } from 'vitest';
import {
  addHrMember, createCompensationRecord, createUser, createVerifiedCompany, expectDbError, query, rpc, superQuery, type TestUser,
} from './helpers';

interface SharedResult {
  status: 'granted' | 'denied';
  reason?: string;
  fields?: Record<string, unknown>;
  currency?: string | null;
}

async function setup() {
  const moderator = await createUser('moderator');
  const company = await createVerifiedCompany(moderator);
  const hr = await addHrMember(company.admin, company.companyId);
  const candidate = await createUser('candidate', 'Anika Das');
  const recordId = await createCompensationRecord(candidate);
  return { moderator, company, hr, candidate, recordId };
}

async function requestAndApprove(
  ctx: { company: { companyId: string }; hr: TestUser; candidate: TestUser; recordId: string },
  requested: string[],
  granted: string[],
  days = 7,
): Promise<string> {
  const requestId = await rpc<string>(ctx.hr, 'create_consent_request', {
    p_company_id: ctx.company.companyId, p_candidate_email: ctx.candidate.email, p_fields: requested,
    p_purpose: 'Compensation benchmarking for a competing offer', p_duration_days: days,
  });
  return rpc<string>(ctx.candidate, 'respond_to_consent_request', {
    p_request_id: requestId, p_approve: true, p_fields: granted, p_duration_days: days, p_compensation_record_id: ctx.recordId,
  });
}

describe('compensation is private by default', () => {
  it('HR cannot read compensation records without consent', async () => {
    const { hr, candidate } = await setup();
    expect(await query(hr, 'select * from public.compensation_records where candidate_id = $1', [candidate.id])).toHaveLength(0);
    expect(await query(hr, 'select * from public.compensation_records')).toHaveLength(0);
  });

  it('HR cannot use an arbitrary permission id', async () => {
    const { hr } = await setup();
    const result = await rpc<SharedResult>(hr, 'access_shared_compensation', { p_permission_id: crypto.randomUUID() });
    expect(result).toEqual({ status: 'denied', reason: 'not_found' });
  });
});

describe('Scenario 4: consent-based field-level sharing', () => {
  it('HR sees only the fields the candidate approved', async () => {
    const ctx = await setup();
    const permissionId = await requestAndApprove(ctx, ['total_ctc', 'fixed_compensation', 'job_title', 'location'], ['total_ctc', 'job_title']);
    const result = await rpc<SharedResult>(ctx.hr, 'access_shared_compensation', { p_permission_id: permissionId });
    expect(result.status).toBe('granted');
    expect(result.fields).toEqual({ total_ctc: 1800000, job_title: 'Engineer' });
    expect(result.currency).toBe('INR');
    const [log] = await query<{ outcome: string; fields_returned: string }>(ctx.candidate,
      'select outcome, fields_returned from public.compensation_access_logs where permission_id = $1', [permissionId]);
    expect(log).toEqual({ outcome: 'granted', fields_returned: '{total_ctc,job_title}' });
  });

  it('candidates cannot grant fields that were not requested', async () => {
    const ctx = await setup();
    const requestId = await rpc<string>(ctx.hr, 'create_consent_request', {
      p_company_id: ctx.company.companyId, p_candidate_email: ctx.candidate.email, p_fields: ['job_title'],
      p_purpose: 'Role verification for interview', p_duration_days: 3,
    });
    await expectDbError(rpc(ctx.candidate, 'respond_to_consent_request', {
      p_request_id: requestId, p_approve: true, p_fields: ['job_title', 'total_ctc'], p_duration_days: 3, p_compensation_record_id: ctx.recordId,
    }), 'OT422');
    await expectDbError(rpc(ctx.candidate, 'respond_to_consent_request', {
      p_request_id: requestId, p_approve: true, p_fields: ['job_title'], p_duration_days: 30, p_compensation_record_id: ctx.recordId,
    }), 'OT422');
  });

  it('another HR user cannot use someone else’s permission', async () => {
    const ctx = await setup();
    const permissionId = await requestAndApprove(ctx, ['total_ctc'], ['total_ctc']);
    const otherHr = await addHrMember(ctx.company.admin, ctx.company.companyId);
    const result = await rpc<SharedResult>(otherHr, 'access_shared_compensation', { p_permission_id: permissionId });
    expect(result).toEqual({ status: 'denied', reason: 'not_found' });
    const logs = await query<{ outcome: string }>(ctx.candidate, 'select outcome from public.compensation_access_logs where accessor_id = $1', [otherHr.id]);
    expect(logs).toEqual([{ outcome: 'denied_not_grantee' }]);
  });

  it('a rejected request creates no permission', async () => {
    const ctx = await setup();
    const requestId = await rpc<string>(ctx.hr, 'create_consent_request', {
      p_company_id: ctx.company.companyId, p_candidate_email: ctx.candidate.email, p_fields: ['total_ctc'],
      p_purpose: 'Compensation benchmarking', p_duration_days: 7,
    });
    const result = await rpc(ctx.candidate, 'respond_to_consent_request', { p_request_id: requestId, p_approve: false });
    expect(result).toBeNull();
    expect(await query(ctx.hr, 'select id from public.consent_permissions where consent_request_id = $1', [requestId])).toHaveLength(0);
    await expectDbError(rpc(ctx.candidate, 'respond_to_consent_request', {
      p_request_id: requestId, p_approve: true, p_fields: ['total_ctc'], p_duration_days: 7, p_compensation_record_id: ctx.recordId,
    }), 'OT409');
  });
});

describe('Scenario 5: revocation and expiry block subsequent access', () => {
  it('revoked consent is rejected and logged', async () => {
    const ctx = await setup();
    const permissionId = await requestAndApprove(ctx, ['total_ctc'], ['total_ctc']);
    expect((await rpc<SharedResult>(ctx.hr, 'access_shared_compensation', { p_permission_id: permissionId })).status).toBe('granted');
    await rpc(ctx.candidate, 'revoke_consent_permission', { p_permission_id: permissionId, p_reason: 'No longer interviewing' });
    const after = await rpc<SharedResult>(ctx.hr, 'access_shared_compensation', { p_permission_id: permissionId });
    expect(after).toEqual({ status: 'denied', reason: 'revoked' });
    const outcomes = await query<{ outcome: string }>(ctx.candidate,
      'select outcome from public.compensation_access_logs where permission_id = $1 order by accessed_at', [permissionId]);
    expect(outcomes.map((o) => o.outcome)).toEqual(['granted', 'denied_revoked']);
    await expectDbError(rpc(ctx.candidate, 'revoke_consent_permission', { p_permission_id: permissionId }), 'OT409');
  });

  it('expired consent is rejected', async () => {
    const ctx = await setup();
    const permissionId = await requestAndApprove(ctx, ['total_ctc'], ['total_ctc'], 1);
    await superQuery(`update public.consent_permissions set granted_at = now() - interval '3 days', expires_at = now() - interval '1 minute' where id = $1`, [permissionId]);
    const result = await rpc<SharedResult>(ctx.hr, 'access_shared_compensation', { p_permission_id: permissionId });
    expect(result).toEqual({ status: 'denied', reason: 'expired' });
  });

  it('access ends when the HR user leaves the company (purpose limitation)', async () => {
    const ctx = await setup();
    const permissionId = await requestAndApprove(ctx, ['total_ctc'], ['total_ctc']);
    const [member] = await superQuery<{ id: string }>('select id from public.company_members where user_id = $1', [ctx.hr.id]);
    await rpc(ctx.company.admin, 'remove_company_member', { p_member_id: member!.id });
    const result = await rpc<SharedResult>(ctx.hr, 'access_shared_compensation', { p_permission_id: permissionId });
    expect(result).toEqual({ status: 'denied', reason: 'not_found' });
  });

  it('only the candidate can revoke their permission', async () => {
    const ctx = await setup();
    const permissionId = await requestAndApprove(ctx, ['total_ctc'], ['total_ctc']);
    const other = await createUser('candidate');
    await expectDbError(rpc(other, 'revoke_consent_permission', { p_permission_id: permissionId }), 'OT404');
    await expectDbError(rpc(ctx.hr, 'revoke_consent_permission', { p_permission_id: permissionId }), 'OT403');
  });
});
