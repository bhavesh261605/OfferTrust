import { describe, expect, it } from 'vitest';
import { VERIFICATION_STATUSES, canTransitionVerification } from '@/lib/domain/verification-state';
import {
  addHrMember, completeProcessing, createUser, createVerifiedCompany, expectDbError, fakeSha, query, rpc, superQuery, uploadDocument,
} from './helpers';

describe('document registration and duplicate detection', () => {
  it('stores the server fingerprint and audit events', async () => {
    const candidate = await createUser('candidate');
    const sha = fakeSha('legit-offer-1');
    const documentId = await uploadDocument(candidate, sha);
    const [fp] = await query<{ sha256: string; algorithm: string }>(candidate, 'select sha256, algorithm from public.document_fingerprints where document_id = $1', [documentId]);
    expect(fp).toEqual({ sha256: sha, algorithm: 'SHA-256' });
    const events = await superQuery<{ action: string }>('select action from public.audit_logs where resource_id = $1 order by created_at', [documentId]);
    expect(events.map((e) => e.action)).toEqual(['document.uploaded', 'document.fingerprinted']);
  });

  it('detects a repeated upload by the same candidate and links the original', async () => {
    const candidate = await createUser('candidate');
    const sha = fakeSha(`repeat-${candidate.id}`);
    const first = await uploadDocument(candidate, sha);
    const second = await uploadDocument(candidate, sha);
    const [row] = await query<{ duplicate_of: string }>(candidate, 'select duplicate_of from public.offer_documents where id = $1', [second]);
    expect(row?.duplicate_of).toBe(first);
    const matches = await rpc<Array<Record<string, unknown>>>('service', 'get_document_matches', { p_document_id: second });
    expect(matches[0]).toMatchObject({ matchType: 'exact', sameOwner: true, documentId: first });
  });

  it('detects cross-account duplicates without revealing the other document', async () => {
    const a = await createUser('candidate');
    const b = await createUser('candidate');
    const sha = fakeSha(`cross-${a.id}`);
    await uploadDocument(a, sha);
    const docB = await uploadDocument(b, sha);
    const [row] = await query<{ duplicate_of: string | null }>(b, 'select duplicate_of from public.offer_documents where id = $1', [docB]);
    expect(row?.duplicate_of).toBeNull();
    const matches = await rpc<Array<Record<string, unknown>>>('service', 'get_document_matches', { p_document_id: docB });
    expect(matches[0]).toMatchObject({ matchType: 'exact', sameOwner: false, documentId: null });
  });

  it('finds similar documents through LSH bands and compares identifiers', async () => {
    const a = await createUser('candidate', 'Rahul Verma');
    const b = await createUser('candidate', 'Rahul Verma');
    const bands = Array.from({ length: 16 }, (_, i) => `b${i}:0000000${i % 10}`);
    const minhash = Array.from({ length: 64 }, (_, i) => i);
    const fields = { candidate_name: 'Rahul Verma', company_name: 'Northwind Labs', offer_reference: 'OFR-SIM-1', annual_ctc: 1800000 };
    for (const [user, ctc] of [[a, 1800000], [b, 2600000]] as const) {
      const doc = await uploadDocument(user);
      await rpc('service', 'start_document_processing', { p_document_id: doc });
      await rpc('service', 'record_document_extraction', {
        p_document_id: doc, p_provider: 'pdf-text', p_confidence: 90, p_fields: { ...fields, annual_ctc: ctc },
        p_text_sha256: fakeSha(`text-${doc}`), p_minhash: minhash, p_lsh_bands: bands,
      });
      if (user === b) {
        const matches = await rpc<Array<Record<string, unknown>>>('service', 'get_document_matches', { p_document_id: doc });
        expect(matches[0]).toMatchObject({ matchType: 'similar', similarity: 1, sameCandidate: true, sameCompany: true, compensationDiffers: true, documentId: null });
      }
    }
  });
});

describe('extraction corrections', () => {
  it('keeps every version and blocks edits after verification', async () => {
    const candidate = await createUser('candidate');
    const doc = await uploadDocument(candidate);
    await completeProcessing(doc, { candidate_name: 'Asha Rao', annual_ctc: 1200000 });
    const version = await rpc<number>(candidate, 'correct_extracted_details', { p_document_id: doc, p_changes: { annual_ctc: 1250000 } });
    expect(version).toBe(2);
    const history = await query<{ version: number; source: string; annual_ctc: string; candidate_name: string }>(
      candidate, 'select version, source, annual_ctc, candidate_name from public.extracted_offer_details where document_id = $1 order by version', [doc],
    );
    expect(history).toEqual([
      { version: 1, source: 'automated', annual_ctc: '1200000.00', candidate_name: 'Asha Rao' },
      { version: 2, source: 'user_correction', annual_ctc: '1250000.00', candidate_name: 'Asha Rao' },
    ]);
    await expectDbError(rpc(candidate, 'correct_extracted_details', { p_document_id: doc, p_changes: { owner_id: 'x' } }), 'OT422');
  });
});

describe('company confirmation workflow', () => {
  async function prepare() {
    const moderator = await createUser('moderator');
    const company = await createVerifiedCompany(moderator);
    const candidate = await createUser('candidate', 'Meera Iyer');
    const doc = await uploadDocument(candidate);
    await completeProcessing(doc, { candidate_name: 'Meera Iyer', job_title: 'Data Analyst', offer_reference: 'OFR-ABC123', annual_ctc: 1400000, issue_date: '2026-11-02' });
    return { moderator, company, candidate, doc };
  }

  it('Scenario 1: company confirmation verifies the offer and creates a public confirmation record', async () => {
    const { company, candidate, doc } = await prepare();
    const requestId = await rpc<string>(candidate, 'request_document_verification', { p_document_id: doc, p_company_id: company.companyId, p_share_compensation: true });

    const claims = await rpc<{ claims: Record<string, unknown> }>(company.admin, 'get_verification_claims', { p_request_id: requestId });
    expect(claims.claims).toMatchObject({ candidateName: 'Meera Iyer', jobTitle: 'Data Analyst' });
    expect((claims.claims.compensation as Record<string, unknown>).annualCtc).toBe(1400000);

    const code = await rpc<string>(company.admin, 'respond_to_verification_request', {
      p_request_id: requestId, p_decision: 'confirm', p_confirmed_fields: ['candidate_identity', 'position', 'offer_reference', 'compensation'],
    });
    expect(code).toMatch(/^OTC-[A-F0-9]{16}$/);
    const [docRow] = await query<{ verification_status: string }>(candidate, 'select verification_status from public.offer_documents where id = $1', [doc]);
    expect(docRow?.verification_status).toBe('verified');

    const record = await rpc<Record<string, unknown>>('anon', 'lookup_confirmation', { p_code: code });
    expect(record).toMatchObject({ found: true, companyVerified: true, currentDocumentStatus: 'verified' });
    expect(JSON.stringify(record)).not.toContain('Meera');
    expect(JSON.stringify(record)).not.toContain('1400000');

    // Replay of the privileged decision is rejected.
    await expectDbError(rpc(company.admin, 'respond_to_verification_request', {
      p_request_id: requestId, p_decision: 'dispute', p_confirmed_fields: [], p_notes: 'Changed our mind later',
    }), 'OT409');
  });

  it('withholds compensation from the company unless the candidate shares it', async () => {
    const { company, candidate, doc } = await prepare();
    const requestId = await rpc<string>(candidate, 'request_document_verification', { p_document_id: doc, p_company_id: company.companyId });
    const claims = await rpc<{ claims: Record<string, unknown> }>(company.admin, 'get_verification_claims', { p_request_id: requestId });
    expect(claims.claims.compensation).toBeNull();
    await expectDbError(rpc(company.admin, 'respond_to_verification_request', {
      p_request_id: requestId, p_decision: 'confirm', p_confirmed_fields: ['candidate_identity', 'position', 'compensation'],
    }), 'OT422');
  });

  it('a dispute flags the document; other companies cannot answer the request', async () => {
    const { moderator, company, candidate, doc } = await prepare();
    const other = await createVerifiedCompany(moderator);
    const requestId = await rpc<string>(candidate, 'request_document_verification', { p_document_id: doc, p_company_id: company.companyId });
    await expectDbError(rpc(other.admin, 'respond_to_verification_request', {
      p_request_id: requestId, p_decision: 'confirm', p_confirmed_fields: ['candidate_identity', 'position'],
    }), 'OT404');
    await rpc(company.admin, 'respond_to_verification_request', {
      p_request_id: requestId, p_decision: 'dispute', p_confirmed_fields: [], p_notes: 'We never issued an offer to this candidate.',
    });
    const [row] = await query<{ verification_status: string }>(candidate, 'select verification_status from public.offer_documents where id = $1', [doc]);
    expect(row?.verification_status).toBe('flagged');
    expect(await query(moderator, 'select id from public.offer_documents where id = $1', [doc])).toHaveLength(1);
  });

  it('unverified companies cannot be asked to confirm offers', async () => {
    const candidate = await createUser('candidate');
    const admin = await createUser('company_admin');
    const companyId = await rpc<string>(admin, 'register_company', { p_name: 'Unverified Co', p_email_domain: `unv-${Date.now()}.example` });
    const doc = await uploadDocument(candidate);
    await completeProcessing(doc, { candidate_name: 'X' });
    await expectDbError(rpc(candidate, 'request_document_verification', { p_document_id: doc, p_company_id: companyId }), 'OT409');
  });

  it('HR reference checks are answered by the issuing company', async () => {
    const moderator = await createUser('moderator');
    const issuer = await createVerifiedCompany(moderator);
    const employer = await createVerifiedCompany(moderator);
    const hr = await addHrMember(employer.admin, employer.companyId);
    const issued = await rpc<{ referenceCode: string }>(issuer.admin, 'issue_offer_reference', {
      p_company_id: issuer.companyId, p_candidate_name: 'Kabir Singh', p_candidate_email: 'kabir@example.test',
      p_job_title: 'Product Manager', p_issue_date: '2026-10-15', p_annual_ctc: 3200000,
    });
    const requestId = await rpc<string>(hr, 'create_reference_check', {
      p_company_id: issuer.companyId, p_offer_reference: issued.referenceCode, p_candidate_email: 'kabir@example.test',
      p_candidate_name: 'Kabir Singh', p_job_title: 'Product Manager',
    });
    const claims = await rpc<{ referenceMatch: Record<string, unknown> }>(issuer.admin, 'get_verification_claims', { p_request_id: requestId });
    expect(claims.referenceMatch).toMatchObject({ found: true, candidateNameMatches: true, candidateEmailMatches: true, jobTitleMatches: true });
    const hrView = await rpc<{ referenceMatch: unknown }>(hr, 'get_verification_claims', { p_request_id: requestId });
    expect(hrView.referenceMatch).toBeNull();
    await rpc(issuer.admin, 'respond_to_verification_request', { p_request_id: requestId, p_decision: 'confirm', p_confirmed_fields: ['candidate_identity', 'position', 'offer_reference'] });
    const [ref] = await query<{ status: string }>(issuer.admin, 'select status from public.offer_references where reference_code = $1', [issued.referenceCode]);
    expect(ref?.status).toBe('confirmed');
  });
});

describe('verification state machine', () => {
  it('database transition table matches the TypeScript definition', async () => {
    for (const from of VERIFICATION_STATUSES) {
      for (const to of VERIFICATION_STATUSES) {
        const [row] = await superQuery<{ allowed: boolean }>('select private.verification_transition_allowed($1, $2) as allowed', [from, to]);
        expect({ from, to, allowed: row?.allowed }).toEqual({ from, to, allowed: canTransitionVerification(from, to) });
      }
    }
  });

  it('rejects invalid transitions even for the table owner', async () => {
    const candidate = await createUser('candidate');
    const doc = await uploadDocument(candidate);
    await superQuery(`update public.offer_documents set verification_status = 'rejected' where id = $1`, [doc]);
    await expectDbError(superQuery(`update public.offer_documents set verification_status = 'verified' where id = $1`, [doc]), 'OT409');
  });

  it('automated analysis can flag but never verify, and never overrides an authoritative outcome', async () => {
    const candidate = await createUser('candidate');
    const doc = await uploadDocument(candidate);
    await completeProcessing(doc, { candidate_name: 'Test' }, 'high');
    const [flagged] = await query<{ verification_status: string }>(candidate, 'select verification_status from public.offer_documents where id = $1', [doc]);
    expect(flagged?.verification_status).toBe('flagged');
    await completeProcessing(doc, { candidate_name: 'Test' }, 'low');
    const [cleared] = await query<{ verification_status: string }>(candidate, 'select verification_status from public.offer_documents where id = $1', [doc]);
    expect(cleared?.verification_status).toBe('pending');
  });
});
