import { describe, expect, it } from 'vitest';
import { RULE_CATALOG } from '@/lib/domain/risk/catalog';
import { analyzeOffer, riskFromFindings } from '@/lib/domain/risk/engine';
import { findLookalikeDomain, isFreeEmailDomain } from '@/lib/domain/risk/rules';
import type { AnalysisContext, DocumentMatch } from '@/lib/domain/risk/types';

const NOW = new Date('2026-11-29T00:00:00Z');

const company = {
  id: 'c1', name: 'Northwind Labs Private Limited', emailDomain: 'northwindlabs.example',
  verificationStatus: 'verified' as const, issuesReferences: true,
};

function context(overrides: Partial<AnalysisContext> = {}, current: Partial<NonNullable<AnalysisContext['current']>> = {}): AnalysisContext {
  return {
    now: NOW,
    ownerName: 'Aarav Mehta',
    current: {
      version: 1, source: 'automated', candidate_name: 'Aarav Mehta', company_name: 'Northwind Labs Private Limited',
      job_title: 'Senior Software Engineer', department: 'Platform Engineering', currency: 'INR', annual_ctc: 2_400_000,
      fixed_compensation: 2_040_000, variable_compensation: 360_000, bonus: 150_000, joining_date: '2027-01-04',
      issue_date: '2026-11-02', signatory: 'Neha Kapoor', offer_reference: 'OFR-NWL2026A1',
      issuer_email: 'careers@northwindlabs.example', issuer_domain: 'northwindlabs.example', ...current,
    },
    automated: null,
    metadata: { provider: 'pdf-text', textLayer: true, extractionConfidence: 98, pdf: { producer: 'Northwind HRMS', creationDate: '2026-11-02T09:30:00Z', modificationDate: '2026-11-02T09:30:00Z' } },
    matches: [],
    company,
    reference: {
      companyId: 'c1', candidateName: 'Aarav Mehta', candidateEmail: 'aarav@example.test', jobTitle: 'Senior Software Engineer',
      issueDate: '2026-11-02', annualCtc: 2_400_000, status: 'issued',
    },
    verifiedDomains: [{ name: company.name, domain: company.emailDomain }],
    registryHits: [],
    companyDisputed: false,
    ...overrides,
  };
}

const ids = (ctx: AnalysisContext) => analyzeOffer(ctx).findings.map((f) => f.ruleId);

const match = (overrides: Partial<DocumentMatch>): DocumentMatch => ({
  matchType: 'similar', similarity: 0.9, sameOwner: false, documentId: null, uploadedAt: '2026-11-01T00:00:00Z',
  sameCandidate: false, sameCompany: true, sameReference: false, compensationDiffers: false, ...overrides,
});

describe('legitimate offer (Scenario 1)', () => {
  it('is low risk and records the recognised reference as a positive signal', () => {
    const result = analyzeOffer(context());
    expect(result.riskLevel).toBe('low');
    expect(result.riskScore).toBe(0);
    expect(result.findings.map((f) => f.ruleId)).toEqual(['REF-003']);
    expect(result.findings[0]).toMatchObject({ severity: 'info', evidence: 'offer_reference:OFR-NWL2026A1', detectedAt: NOW.toISOString() });
  });
});

describe('suspicious offer (Scenario 3)', () => {
  it('flags inconsistent salary, dates, look-alike domain, unknown reference and edited metadata', () => {
    const result = analyzeOffer(context(
      {
        reference: null,
        metadata: { textLayer: true, extractionConfidence: 98, pdf: { producer: 'Canva', creationDate: '2026-11-02T09:30:00Z', modificationDate: '2026-11-09T18:00:00Z' } },
      },
      {
        annual_ctc: 1_800_000, fixed_compensation: 2_100_000, variable_compensation: 400_000, joining_date: '2026-10-15',
        offer_reference: 'OFR-NWL9921X', issuer_email: 'hr.onboarding@northwindlabs-careers.example', issuer_domain: 'northwindlabs-careers.example',
      },
    ));
    expect(result.riskLevel).toBe('high');
    expect(result.riskScore).toBe(100);
    expect(result.findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['CMP-001', 'DATE-001', 'MAIL-002', 'MAIL-003', 'REF-001', 'DOC-003', 'DOC-004']));
    for (const finding of result.findings) {
      expect(finding).toEqual(expect.objectContaining({ ruleId: expect.any(String), description: expect.any(String), evidence: expect.any(String), recommendation: expect.any(String) }));
    }
    expect(result.findings[0]?.severity).toBe('high');
  });
});

describe('duplicate rules', () => {
  it('treats a same-account exact duplicate as informational', () => {
    expect(ids(context({ matches: [match({ matchType: 'exact', sameOwner: true, documentId: 'd0', similarity: 1 })] }))).toContain('DUP-001');
    expect(analyzeOffer(context({ matches: [match({ matchType: 'exact', sameOwner: true, documentId: 'd0' })] })).riskLevel).toBe('low');
  });

  it('flags an identical file from another account as high risk', () => {
    const result = analyzeOffer(context({ matches: [match({ matchType: 'exact', similarity: 1 })] }));
    expect(result.findings.map((f) => f.ruleId)).toContain('DUP-002');
    expect(result.riskLevel).toBe('high');
  });

  it('does not accuse similar templates: different candidate is informational only', () => {
    const result = analyzeOffer(context({ matches: [match({ matchType: 'similar', similarity: 0.92, sameCandidate: false })] }));
    expect(result.findings.map((f) => f.ruleId)).toContain('DUP-004');
    expect(result.riskLevel).toBe('low');
  });

  it('flags same candidate + company with different compensation', () => {
    expect(ids(context({ matches: [match({ sameCandidate: true, sameCompany: true, compensationDiffers: true })] }))).toContain('DUP-006');
  });

  it('flags a reference reused for another candidate', () => {
    expect(ids(context({ matches: [match({ matchType: 'shared_reference', sameCandidate: false, sameReference: true })] }))).toContain('DUP-005');
  });
});

describe('compensation, date and issuer rules', () => {
  it('detects components exceeding CTC and unusual variable share', () => {
    expect(ids(context({}, { fixed_compensation: 1_900_000, variable_compensation: 900_000 }))).toEqual(expect.arrayContaining(['CMP-002']));
    expect(ids(context({}, { fixed_compensation: 1_000_000, variable_compensation: 1_300_000 }))).toContain('CMP-004');
    expect(ids(context({}, { fixed_compensation: 1_000_000, variable_compensation: 200_000 }))).toContain('CMP-003');
    expect(ids(context({}, { annual_ctc: 20_000 }))).toContain('CMP-005');
  });

  it('detects future and inconsistent dates', () => {
    expect(ids(context({}, { issue_date: '2027-03-01', joining_date: '2027-04-01' }))).toContain('DATE-002');
    expect(ids(context({}, { joining_date: '2028-12-01' }))).toContain('DATE-003');
    expect(ids(context({}, { issue_date: '2022-01-10', joining_date: '2022-02-10' }))).toContain('DATE-004');
  });

  it('detects free webmail issuers', () => {
    expect(ids(context({}, { issuer_email: 'northwind.hr@gmail.com', issuer_domain: 'gmail.com' }))).toContain('MAIL-001');
    expect(isFreeEmailDomain('Outlook.com')).toBe(true);
  });

  it('recognises look-alike domains but not legitimate subdomains', () => {
    const verified = [{ name: 'Northwind', domain: 'northwindlabs.example' }];
    expect(findLookalikeDomain('northwindlabs-careers.example', verified)?.domain).toBe('northwindlabs.example');
    expect(findLookalikeDomain('northwlndlabs.example', verified)).not.toBeNull();
    expect(findLookalikeDomain('careers.northwindlabs.example', verified)).toBeNull();
    expect(findLookalikeDomain('contoso.example', verified)).toBeNull();
  });
});

describe('company, reference and document rules', () => {
  it('reports unregistered and unverified companies', () => {
    expect(ids(context({ company: null, reference: null }))).toContain('CO-001');
    expect(ids(context({ company: { ...company, verificationStatus: 'pending' } }))).toContain('CO-002');
    expect(ids(context({ registryHits: [{ caseNumber: 'OT-2026-000001', reference: 'northwindlabs.example' }] }))).toContain('CO-003');
  });

  it('compares the document with the company reference record', () => {
    const ref = context().reference!;
    expect(ids(context({ reference: { ...ref, jobTitle: 'Intern' } }))).toContain('REF-002');
    expect(ids(context({ reference: { ...ref, status: 'revoked' } }))).toContain('REF-006');
    expect(ids(context({ reference: { ...ref, companyId: 'other' } }))).toContain('REF-005');
    expect(ids(context({}, { offer_reference: null }))).toContain('REF-004');
  });

  it('flags missing key fields, low confidence and foreign candidate names', () => {
    expect(ids(context({}, { candidate_name: null, annual_ctc: null, job_title: null }))).toContain('DOC-001');
    expect(ids(context({ metadata: { textLayer: false } }))).toContain('DOC-002');
    expect(ids(context({}, { candidate_name: 'Someone Else' }))).toContain('DOC-006');
  });

  it('flags manual corrections that move key values away from the automated reading', () => {
    const automated = { ...context().current!, annual_ctc: 1_800_000 };
    expect(ids(context({ automated }, { source: 'user_correction', version: 2 }))).toContain('COR-001');
    expect(ids(context({ automated: { ...context().current! } }, { source: 'user_correction', version: 2 }))).not.toContain('COR-001');
  });

  it('flags company disputes', () => {
    expect(ids(context({ companyDisputed: true }))).toContain('CONF-001');
  });
});

describe('scoring and catalogue', () => {
  it('maps severities to risk levels', () => {
    expect(riskFromFindings([])).toEqual({ riskScore: 0, riskLevel: 'low' });
    expect(riskFromFindings([{ severity: 'low' }, { severity: 'low' }])).toEqual({ riskScore: 10, riskLevel: 'low' });
    expect(riskFromFindings([{ severity: 'medium' }])).toEqual({ riskScore: 15, riskLevel: 'medium' });
    expect(riskFromFindings([{ severity: 'high' }])).toEqual({ riskScore: 35, riskLevel: 'high' });
    expect(riskFromFindings(Array.from({ length: 5 }, () => ({ severity: 'high' as const }))).riskScore).toBe(100);
  });

  it('every catalogue entry is complete', () => {
    for (const [id, rule] of Object.entries(RULE_CATALOG)) {
      expect(id).toMatch(/^[A-Z]+-\d{3}$/);
      expect(rule.title.length).toBeGreaterThan(5);
      expect(rule.recommendation.length).toBeGreaterThan(10);
    }
  });
});
