import { analyzeOffer } from './domain/risk/engine';
import type { AnalysisContext } from './domain/risk/types';

export type DemoScenario = 'consistent' | 'suspicious' | 'duplicate';

/** Fixed fictional snapshots keep the public demo deterministic, without backend access. */
export function demoAnalysis(scenario: DemoScenario) {
  const company = {
    id: 'demo-company', name: 'Northwind Labs Private Limited', emailDomain: 'northwindlabs.example',
    verificationStatus: 'verified' as const, issuesReferences: true,
  };
  const context: AnalysisContext = {
    now: new Date('2026-11-29T00:00:00Z'), ownerName: 'Aarav Mehta',
    current: {
      version: 1, source: 'automated', candidate_name: 'Aarav Mehta', company_name: company.name,
      job_title: 'Senior Software Engineer', currency: 'INR', annual_ctc: 2400000,
      fixed_compensation: 2040000, variable_compensation: 360000, bonus: 0,
      joining_date: '2027-01-04', issue_date: '2026-11-02', signatory: 'Neha Kapoor',
      offer_reference: 'OFR-NWL2026A1', issuer_email: 'careers@northwindlabs.example', issuer_domain: company.emailDomain,
    },
    automated: null, metadata: { textLayer: true, extractionConfidence: 98, provider: 'pdf-text' },
    matches: [], company,
    reference: {
      companyId: company.id, candidateName: 'Aarav Mehta', candidateEmail: 'aarav@demo.example',
      jobTitle: 'Senior Software Engineer', issueDate: '2026-11-02', annualCtc: 2400000, status: 'issued',
    },
    verifiedDomains: [{ name: company.name, domain: company.emailDomain }], registryHits: [], companyDisputed: false,
  };
  if (scenario === 'suspicious') {
    context.current = { ...context.current, annual_ctc: 1800000, fixed_compensation: 2100000,
      variable_compensation: 400000, joining_date: '2026-10-15', offer_reference: 'OFR-UNKNOWN',
      issuer_email: 'hr@northwindlabs-careers.example', issuer_domain: 'northwindlabs-careers.example' };
    context.reference = null;
    context.metadata.pdf = { producer: 'Canva', creationDate: '2026-11-02T09:30:00Z', modificationDate: '2026-11-09T18:00:00Z' };
  }
  if (scenario === 'duplicate') {
    context.matches = [{ matchType: 'exact', similarity: 1, sameOwner: false, documentId: null,
      uploadedAt: '2026-11-01T00:00:00Z', sameCandidate: null, sameCompany: true,
      sameReference: true, compensationDiffers: false }];
  }
  return analyzeOffer(context);
}
