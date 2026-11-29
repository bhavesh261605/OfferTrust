import type { ExtractedOfferFields } from '../extraction/parse-offer-text';

export type Severity = 'info' | 'low' | 'medium' | 'high';
export type RiskLevel = 'low' | 'medium' | 'high';
export type FindingCategory =
  | 'duplicate'
  | 'compensation'
  | 'dates'
  | 'issuer'
  | 'company'
  | 'reference'
  | 'document'
  | 'confirmation';

/** One explainable rule outcome. Findings are risk indicators, never proof of fraud. */
export interface Finding {
  ruleId: string;
  category: FindingCategory;
  severity: Severity;
  title: string;
  description: string;
  evidence: string;
  recommendation: string;
  detectedAt: string;
}

export interface DocumentMatch {
  matchType: 'exact' | 'same_text' | 'similar' | 'shared_reference';
  similarity: number;
  sameOwner: boolean;
  documentId: string | null;
  uploadedAt: string;
  sameCandidate: boolean | null;
  sameCompany: boolean | null;
  sameReference: boolean | null;
  compensationDiffers: boolean;
}

export interface PdfMetadata {
  producer?: string | null;
  creator?: string | null;
  creationDate?: string | null;
  modificationDate?: string | null;
  hasDigitalSignature?: boolean;
}

export interface DocumentMetadata {
  provider?: string;
  textLayer?: boolean;
  extractionConfidence?: number | null;
  pdf?: PdfMetadata | null;
}

export type ExtractionSnapshot = Partial<ExtractedOfferFields> & {
  version?: number | null;
  source?: 'automated' | 'user_correction' | null;
};

export interface MatchedCompany {
  id: string;
  name: string;
  emailDomain: string;
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected' | 'suspended';
  issuesReferences: boolean;
}

export interface IssuedReference {
  companyId: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  issueDate: string;
  annualCtc: number | null;
  status: 'issued' | 'confirmed' | 'revoked';
}

export interface AnalysisContext {
  now: Date;
  ownerName: string | null;
  current: ExtractionSnapshot | null;
  automated: ExtractionSnapshot | null;
  metadata: DocumentMetadata;
  matches: DocumentMatch[];
  company: MatchedCompany | null;
  reference: IssuedReference | null;
  verifiedDomains: { name: string; domain: string }[];
  registryHits: { caseNumber: string; reference: string }[];
  companyDisputed: boolean;
}

/** What a rule returns; the engine adds catalogue data and the timestamp. */
export interface RuleHit {
  ruleId: string;
  description: string;
  evidence: string;
}

export type Rule = (context: AnalysisContext) => RuleHit[];

export interface AnalysisResult {
  engineVersion: string;
  riskLevel: RiskLevel;
  riskScore: number;
  findings: Finding[];
}
