import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeOffer } from '@/lib/domain/risk/engine';
import { parseOfferText } from '@/lib/domain/extraction/parse-offer-text';
import {
  compensationRecordSchema, confirmationResponseSchema, consentRequestSchema, extractionCorrectionSchema, fraudReportSchema, signUpSchema,
} from '@/lib/validation/schemas';
import { AppError, fromDatabaseError, toActionError } from '@/server/errors';
import { pdfTextProvider } from '@/server/ocr/providers';
import { parseAnalysisContext } from '@/server/pipeline/analysis-context';

describe('input validation', () => {
  const validSignUp = { fullName: 'Aarav Mehta', email: 'Aarav@Example.test ', password: 'correcthorse42', role: 'candidate', acceptTerms: true };

  it('normalises email and accepts a valid sign-up', () => {
    expect(signUpSchema.parse(validSignUp).email).toBe('aarav@example.test');
  });

  it('rejects weak passwords and the moderator role', () => {
    expect(signUpSchema.safeParse({ ...validSignUp, password: 'short1' }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...validSignUp, password: 'onlyletterspassword' }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...validSignUp, role: 'moderator' }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...validSignUp, acceptTerms: false }).success).toBe(false);
  });

  it('converts empty optional money fields to null and rejects formatted numbers', () => {
    const base = { label: 'Offer', companyName: 'Acme', jobTitle: 'Engineer', location: '', currency: 'inr', totalCtc: '1800000', fixedCompensation: '', variableCompensation: '', joiningBonus: '', annualBonus: '', documentId: '' };
    expect(compensationRecordSchema.parse(base)).toMatchObject({ currency: 'INR', totalCtc: 1_800_000, fixedCompensation: null, documentId: null, location: null });
    expect(compensationRecordSchema.safeParse({ ...base, totalCtc: '18,00,000' }).success).toBe(false);
  });

  it('validates consent requests', () => {
    const base = { companyId: '6f1c2a5e-8f53-4c4c-9a55-1f2d0c7a9b11', candidateEmail: 'c@example.test', fields: ['total_ctc'], purpose: 'Benchmarking a competing offer', durationDays: 7 };
    expect(consentRequestSchema.safeParse(base).success).toBe(true);
    expect(consentRequestSchema.safeParse({ ...base, fields: [] }).success).toBe(false);
    expect(consentRequestSchema.safeParse({ ...base, fields: ['password'] }).success).toBe(false);
    expect(consentRequestSchema.safeParse({ ...base, durationDays: 365 }).success).toBe(false);
  });

  it('requires identity and position for confirmations and an explanation for disputes', () => {
    const id = '6f1c2a5e-8f53-4c4c-9a55-1f2d0c7a9b11';
    expect(confirmationResponseSchema.safeParse({ requestId: id, decision: 'confirm', confirmedFields: ['position'], notes: '' }).success).toBe(false);
    expect(confirmationResponseSchema.safeParse({ requestId: id, decision: 'confirm', confirmedFields: ['candidate_identity', 'position'], notes: '' }).success).toBe(true);
    expect(confirmationResponseSchema.safeParse({ requestId: id, decision: 'dispute', confirmedFields: [], notes: 'no' }).success).toBe(false);
  });

  it('requires a document for offer-document reports', () => {
    const report = { entityType: 'offer_document', entityReference: 'Offer letter', category: 'fake_offer_letter', title: 'Fake offer', description: 'Recruiter requested a deposit to confirm.', relatedDocumentId: '', relatedCompanyId: '' };
    expect(fraudReportSchema.safeParse(report).success).toBe(false);
    expect(fraudReportSchema.safeParse({ ...report, entityType: 'recruiter' }).success).toBe(true);
  });

  it('normalises correction input', () => {
    const parsed = extractionCorrectionSchema.parse({
      candidate_name: ' Aarav ', company_name: '', job_title: '', department: '', currency: 'inr', annual_ctc: '2400000', fixed_compensation: '',
      variable_compensation: '', bonus: '', joining_date: '2027-01-04', issue_date: '', signatory: '', offer_reference: 'ofr-1', issuer_email: '',
    });
    expect(parsed).toMatchObject({ candidate_name: 'Aarav', company_name: null, currency: 'INR', annual_ctc: 2_400_000, offer_reference: 'OFR-1', issuer_email: null });
  });
});

describe('error mapping', () => {
  it('passes through user-safe database messages and hides internal ones', () => {
    expect(fromDatabaseError({ code: 'OT409', message: 'This request has already been answered' })).toMatchObject({ code: 'conflict', message: 'This request has already been answered' });
    const internal = fromDatabaseError({ code: 'XX000', message: 'relation secret_table does not exist' });
    expect(internal.code).toBe('internal');
    expect(internal.message).not.toContain('secret_table');
    expect(fromDatabaseError({ code: '42501', message: 'permission denied for table compensation_records' }).message).not.toContain('compensation_records');
  });

  it('converts validation failures into field errors', () => {
    const result = signUpSchema.safeParse({});
    const error = toActionError(result.error);
    expect(error.code).toBe('validation');
    expect(Object.keys(error.fieldErrors ?? {})).toEqual(expect.arrayContaining(['fullName', 'email', 'password']));
    expect(toActionError(new AppError('forbidden')).message).toMatch(/permission/);
    expect(toActionError(new Error('boom'))).toEqual({ code: 'internal', message: 'Something went wrong. Please try again.' });
  });
});

describe('pipeline integration: document → extraction → analysis', () => {
  it('parses the database context and flags the suspicious demo offer', async () => {
    const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../demo/documents/suspicious-offer-aarav-mehta.pdf')));
    const ocr = await pdfTextProvider.extract(bytes, 'application/pdf');
    const current = { version: 1, source: 'automated', ...parseOfferText(ocr.text) };
    const { context, companyId } = parseAnalysisContext({
      document: { metadata: { provider: ocr.provider, textLayer: ocr.textLayer, extractionConfidence: 98, pdf: ocr.pdf } },
      ownerName: 'Aarav Mehta',
      current,
      automated: current,
      matches: [],
      company: { id: 'c1', name: 'Northwind Labs Private Limited', emailDomain: 'northwindlabs.example', verificationStatus: 'verified', issuesReferences: true },
      reference: null,
      verifiedDomains: [{ name: 'Northwind Labs Private Limited', domain: 'northwindlabs.example' }],
      registryHits: [],
      companyDisputed: false,
      companyId: 'c1',
    }, new Date('2026-11-29T00:00:00Z'));
    expect(companyId).toBe('c1');
    const result = analyzeOffer(context);
    expect(result.riskLevel).toBe('high');
    expect(result.findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['CMP-001', 'DATE-001', 'MAIL-003', 'REF-001', 'DOC-003', 'DOC-004']));
  });

  it('rejects malformed context payloads', () => {
    expect(() => parseAnalysisContext({ document: {} })).toThrow();
  });
});
