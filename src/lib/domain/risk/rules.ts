/**
 * Explainable anomaly rules. Each rule is a pure function of the analysis context and
 * returns zero or more hits referencing the rule catalogue.
 */
import { missingKeyFields } from '../extraction/parse-offer-text';
import { domainLabel, homoglyphFold, isSameOrSubdomain, levenshtein, namesMatch, sameText } from '../strings';
import type { RuleId } from './catalog';
import type { AnalysisContext, Rule, RuleHit } from './types';

const DAY_MS = 86_400_000;

function hit(ruleId: RuleId, description: string, evidence: string): RuleHit {
  return { ruleId, description, evidence };
}

function extractionEvidence(context: AnalysisContext, field: string): string {
  return `extraction:v${context.current?.version ?? 1}:${field}`;
}

function formatAmount(value: number): string {
  return value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const duplicateRules: Rule = (context) => {
  const hits: RuleHit[] = [];
  const seen = new Set<RuleId>();
  const add = (ruleId: RuleId, description: string, evidence: string) => {
    if (seen.has(ruleId)) return;
    seen.add(ruleId);
    hits.push(hit(ruleId, description, evidence));
  };

  for (const match of context.matches) {
    const reference = match.sameOwner && match.documentId ? `document:${match.documentId}` : 'cross-account-match';
    const sameRecordManipulated = match.sameCandidate === true && match.sameCompany === true && match.compensationDiffers;

    if (match.matchType === 'exact') {
      if (match.sameOwner) {
        add('DUP-001', `You uploaded this exact file on ${match.uploadedAt.slice(0, 10)} (document ${match.documentId}).`, reference);
      } else {
        add('DUP-002', 'A file with an identical SHA-256 fingerprint was submitted by a different account.', 'fingerprint:sha256');
      }
    } else if (sameRecordManipulated) {
      add('DUP-006', `A ${match.sameOwner ? 'previous upload of yours' : 'document from another account'} has the same candidate and company but different compensation figures.`, reference);
    } else if (match.matchType === 'same_text') {
      if (!match.sameOwner) {
        add('DUP-003', 'Another account submitted a different file with identical text content.', 'fingerprint:text');
      }
    } else if (match.matchType === 'shared_reference' && match.sameCandidate === false) {
      add('DUP-005', 'The same offer reference appears on a document issued to a different candidate.', reference);
    } else if (match.matchType === 'similar') {
      add('DUP-004', `Content is ${Math.round(match.similarity * 100)}% similar to another offer, consistent with a shared template.`, reference);
    }
  }
  return hits;
};

export const compensationRules: Rule = (context) => {
  const c = context.current;
  const ctc = c?.annual_ctc ?? null;
  if (ctc === null || ctc === undefined) return [];
  const hits: RuleHit[] = [];
  const fixed = c?.fixed_compensation ?? null;
  const variable = c?.variable_compensation ?? null;
  const bonus = c?.bonus ?? null;

  if (ctc <= 0 || ctc > 1_000_000_000 || (c?.currency === 'INR' && ctc < 50_000)) {
    hits.push(hit('CMP-005', `The annual CTC of ${formatAmount(ctc)} is outside a plausible range.`, extractionEvidence(context, 'annual_ctc')));
    return hits;
  }
  if (fixed !== null && fixed > ctc * 1.01) {
    hits.push(hit('CMP-001', `Fixed pay (${formatAmount(fixed)}) is greater than the stated CTC (${formatAmount(ctc)}).`, extractionEvidence(context, 'fixed_compensation')));
  } else if (fixed !== null && variable !== null && fixed + variable > ctc * 1.02) {
    hits.push(hit('CMP-002', `Fixed (${formatAmount(fixed)}) plus variable (${formatAmount(variable)}) is ${formatAmount(fixed + variable)}, more than the stated CTC of ${formatAmount(ctc)}.`, extractionEvidence(context, 'annual_ctc')));
  } else if (fixed !== null && variable !== null && fixed + variable < ctc * 0.75) {
    hits.push(hit('CMP-003', `Fixed and variable pay account for only ${Math.round(((fixed + variable) / ctc) * 100)}% of the stated CTC.`, extractionEvidence(context, 'annual_ctc')));
  }
  if (variable !== null && variable > ctc * 0.5) {
    hits.push(hit('CMP-004', `Variable pay is ${Math.round((variable / ctc) * 100)}% of the total CTC.`, extractionEvidence(context, 'variable_compensation')));
  }
  if (bonus !== null && bonus > ctc) {
    hits.push(hit('CMP-006', `The bonus (${formatAmount(bonus)}) exceeds the annual CTC.`, extractionEvidence(context, 'bonus')));
  }
  return hits;
};

export const dateRules: Rule = (context) => {
  const hits: RuleHit[] = [];
  const issue = parseIsoDate(context.current?.issue_date);
  const joining = parseIsoDate(context.current?.joining_date);
  const today = Date.UTC(context.now.getUTCFullYear(), context.now.getUTCMonth(), context.now.getUTCDate());

  if (issue && joining && joining.getTime() < issue.getTime()) {
    hits.push(hit('DATE-001', `Joining date ${context.current?.joining_date} is before the issue date ${context.current?.issue_date}.`, extractionEvidence(context, 'joining_date')));
  }
  if (issue && issue.getTime() > today + DAY_MS) {
    hits.push(hit('DATE-002', `The offer is dated ${context.current?.issue_date}, which is in the future.`, extractionEvidence(context, 'issue_date')));
  }
  if (issue && joining && joining.getTime() - issue.getTime() > 548 * DAY_MS) {
    hits.push(hit('DATE-003', 'The joining date is more than 18 months after the issue date.', extractionEvidence(context, 'joining_date')));
  }
  if (issue && today - issue.getTime() > 3 * 365 * DAY_MS) {
    hits.push(hit('DATE-004', `The offer was issued on ${context.current?.issue_date}.`, extractionEvidence(context, 'issue_date')));
  }
  return hits;
};

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.in', 'outlook.com', 'hotmail.com',
  'live.com', 'msn.com', 'aol.com', 'icloud.com', 'me.com', 'protonmail.com', 'proton.me', 'rediffmail.com',
  'yandex.com', 'mail.com', 'gmx.com', 'gmx.net', 'zohomail.in', 'tutanota.com',
]);

export function isFreeEmailDomain(domain: string): boolean {
  return FREE_EMAIL_DOMAINS.has(domain.toLowerCase());
}

export function findLookalikeDomain(domain: string, verified: readonly { name: string; domain: string }[]): { name: string; domain: string } | null {
  const candidate = domain.toLowerCase();
  const label = domainLabel(candidate);
  const folded = homoglyphFold(label);
  for (const entry of verified) {
    if (isSameOrSubdomain(candidate, entry.domain)) return null;
  }
  for (const entry of verified) {
    const target = domainLabel(entry.domain);
    if (target.length < 4) continue;
    const distance = levenshtein(label, target);
    const embedsBrand = label !== target && label.includes(target) && /[-]|careers|jobs|hr|hiring|recruit|offer/.test(label.replace(target, ''));
    const homoglyph = label !== target && homoglyphFold(target) === folded;
    if ((distance > 0 && distance <= 2) || homoglyph || embedsBrand) {
      return entry;
    }
  }
  return null;
}

export const issuerRules: Rule = (context) => {
  const domain = context.current?.issuer_domain?.toLowerCase() ?? null;
  if (!domain) {
    return [hit('MAIL-004', 'No sender email address was found in the document.', extractionEvidence(context, 'issuer_email'))];
  }
  if (isFreeEmailDomain(domain)) {
    return [hit('MAIL-001', `The offer lists a ${domain} address as the issuer.`, extractionEvidence(context, 'issuer_domain'))];
  }
  const hits: RuleHit[] = [];
  const company = context.company;
  if (company && company.verificationStatus === 'verified' && !isSameOrSubdomain(domain, company.emailDomain)) {
    hits.push(hit('MAIL-002', `Issuer domain ${domain} does not belong to ${company.name} (verified domain ${company.emailDomain}).`, extractionEvidence(context, 'issuer_domain')));
  }
  const lookalike = findLookalikeDomain(domain, context.verifiedDomains);
  if (lookalike) {
    hits.push(hit('MAIL-003', `${domain} closely resembles ${lookalike.domain}, the verified domain of ${lookalike.name}.`, extractionEvidence(context, 'issuer_domain')));
  }
  return hits;
};

export const companyRules: Rule = (context) => {
  const hits: RuleHit[] = [];
  const name = context.current?.company_name;
  if (name && !context.company) {
    hits.push(hit('CO-001', `"${name}" is not registered on OfferTrust.`, extractionEvidence(context, 'company_name')));
  } else if (context.company && context.company.verificationStatus !== 'verified') {
    hits.push(hit('CO-002', `${context.company.name} is registered but its verification status is "${context.company.verificationStatus}".`, `company:${context.company.id}`));
  }
  for (const entry of context.registryHits) {
    hits.push(hit('CO-003', `Registry case ${entry.caseNumber} concerns "${entry.reference}".`, `registry:${entry.caseNumber}`));
  }
  return hits;
};

export const referenceRules: Rule = (context) => {
  const code = context.current?.offer_reference;
  if (!code) {
    return [hit('REF-004', 'The document does not contain a recognisable offer reference number.', extractionEvidence(context, 'offer_reference'))];
  }
  const reference = context.reference;
  const company = context.company;
  const evidence = `offer_reference:${code}`;
  if (!reference) {
    if (company?.verificationStatus === 'verified' && company.issuesReferences) {
      return [hit('REF-001', `${company.name} issues offer references on OfferTrust but has no record of ${code}.`, evidence)];
    }
    return [];
  }
  if (company && reference.companyId !== company.id) {
    return [hit('REF-005', `Reference ${code} was issued by a different company than ${company.name}.`, evidence)];
  }
  if (reference.status === 'revoked') {
    return [hit('REF-006', `Reference ${code} has been revoked by the issuing company.`, evidence)];
  }
  const current = context.current;
  const mismatches: string[] = [];
  if (current?.candidate_name && !namesMatch(current.candidate_name, reference.candidateName)) mismatches.push('candidate name');
  if (current?.job_title && !sameText(current.job_title, reference.jobTitle)) mismatches.push('job title');
  if (current?.issue_date && current.issue_date !== reference.issueDate) mismatches.push('issue date');
  if (current?.annual_ctc != null && reference.annualCtc != null && Math.abs(current.annual_ctc - reference.annualCtc) > 1) {
    mismatches.push('annual CTC');
  }
  if (mismatches.length > 0) {
    return [hit('REF-002', `The ${mismatches.join(', ')} on this document differ from the company's record for ${code}.`, evidence)];
  }
  return [hit('REF-003', `Reference ${code} matches a record issued by the company.`, evidence)];
};

const EDITING_TOOLS = /photoshop|gimp|canva|ilovepdf|smallpdf|sejda|pdfescape|pdf\s?editor|inkscape|paint|pixlr|pdffiller|dochub|sodapdf|pdf-xchange editor/i;

export const documentRules: Rule = (context) => {
  const hits: RuleHit[] = [];
  const current = context.current ?? {};
  const missing = missingKeyFields(current);
  if (missing.length >= 2) {
    hits.push(hit('DOC-001', `Missing: ${missing.map((field) => field.replace(/_/g, ' ')).join(', ')}.`, `extraction:v${context.current?.version ?? 1}`));
  }

  const meta = context.metadata;
  if (meta.textLayer === false || (meta.extractionConfidence != null && meta.extractionConfidence < 40)) {
    hits.push(hit('DOC-002', meta.textLayer === false
      ? 'No machine-readable text was found in the document.'
      : `Automated extraction confidence was ${meta.extractionConfidence}%.`, 'extraction:confidence'));
  }

  const pdf = meta.pdf;
  if (pdf) {
    const tool = [pdf.producer, pdf.creator].find((value) => value && EDITING_TOOLS.test(value));
    if (tool) hits.push(hit('DOC-003', `The PDF metadata names "${tool}".`, 'pdf-metadata:producer'));
    const created = pdf.creationDate ? Date.parse(pdf.creationDate) : Number.NaN;
    const modified = pdf.modificationDate ? Date.parse(pdf.modificationDate) : Number.NaN;
    if (Number.isFinite(created) && Number.isFinite(modified) && modified - created > DAY_MS) {
      hits.push(hit('DOC-004', `The PDF was modified ${Math.round((modified - created) / DAY_MS)} day(s) after it was created.`, 'pdf-metadata:dates'));
    }
    if (pdf.hasDigitalSignature) {
      hits.push(hit('DOC-005', 'The PDF contains a signature field.', 'pdf-metadata:signature'));
    }
  }

  if (current.candidate_name && context.ownerName && !namesMatch(current.candidate_name, context.ownerName)) {
    hits.push(hit('DOC-006', `The letter is addressed to "${current.candidate_name}".`, extractionEvidence(context, 'candidate_name')));
  }

  const automated = context.automated;
  if (context.current?.source === 'user_correction' && automated) {
    const changed: string[] = [];
    for (const field of ['annual_ctc', 'fixed_compensation', 'variable_compensation', 'bonus'] as const) {
      const before = automated[field];
      const after = current[field];
      if (before != null && after != null && Math.abs(after - before) > Math.max(1, before * 0.05)) changed.push(field.replace(/_/g, ' '));
    }
    for (const field of ['candidate_name', 'company_name', 'offer_reference', 'issue_date', 'joining_date'] as const) {
      const before = automated[field];
      const after = current[field];
      if (before && after && before !== after) changed.push(field.replace(/_/g, ' '));
    }
    if (changed.length > 0) {
      hits.push(hit('COR-001', `Manually changed: ${changed.join(', ')}.`, `extraction:v${context.current?.version ?? 1}`));
    }
  }

  if (context.companyDisputed) {
    hits.push(hit('CONF-001', 'The issuing company recorded a dispute for this document.', 'verification_evidence:company_dispute'));
  }
  return hits;
};

export const ALL_RULES: readonly Rule[] = [
  duplicateRules, compensationRules, dateRules, issuerRules, companyRules, referenceRules, documentRules,
];
