import type { FindingCategory, Severity } from './types';

interface RuleDefinition {
  category: FindingCategory;
  severity: Severity;
  title: string;
  recommendation: string;
}

/**
 * The complete, documented catalogue of automated checks. Every finding the engine emits
 * references one of these identifiers.
 */
export const RULE_CATALOG = {
  'DUP-001': {
    category: 'duplicate', severity: 'info', title: 'Same file uploaded again',
    recommendation: 'No action needed. Use the earlier record for verification.',
  },
  'DUP-002': {
    category: 'duplicate', severity: 'high', title: 'Identical file submitted by another account',
    recommendation: 'Confirm the offer was issued to you and request confirmation from the company.',
  },
  'DUP-003': {
    category: 'duplicate', severity: 'medium', title: 'Same content in a different file',
    recommendation: 'Check whether the document was re-saved or copied from another submission.',
  },
  'DUP-004': {
    category: 'duplicate', severity: 'info', title: 'Matches a common offer template',
    recommendation: 'Similar templates are normal for one employer. Not an indicator of fraud by itself.',
  },
  'DUP-005': {
    category: 'duplicate', severity: 'high', title: 'Offer reference reused for a different candidate',
    recommendation: 'Ask the issuing company to confirm which candidate this reference belongs to.',
  },
  'DUP-006': {
    category: 'duplicate', severity: 'high', title: 'Same offer with different compensation',
    recommendation: 'Compare both versions with the company; one of them may have been altered.',
  },
  'CMP-001': {
    category: 'compensation', severity: 'high', title: 'Fixed pay exceeds total CTC',
    recommendation: 'Verify the compensation table with the issuing company.',
  },
  'CMP-002': {
    category: 'compensation', severity: 'high', title: 'Components exceed total CTC',
    recommendation: 'Verify the compensation breakdown with the issuing company.',
  },
  'CMP-003': {
    category: 'compensation', severity: 'medium', title: 'Large unexplained gap in compensation',
    recommendation: 'Confirm which benefits make up the remaining CTC.',
  },
  'CMP-004': {
    category: 'compensation', severity: 'medium', title: 'Unusually high variable share',
    recommendation: 'Confirm the variable component and payout conditions.',
  },
  'CMP-005': {
    category: 'compensation', severity: 'high', title: 'Implausible compensation amount',
    recommendation: 'Check the extracted amount and correct it if OCR misread the figure.',
  },
  'CMP-006': {
    category: 'compensation', severity: 'medium', title: 'Bonus larger than total CTC',
    recommendation: 'Confirm the bonus terms with the issuing company.',
  },
  'DATE-001': {
    category: 'dates', severity: 'high', title: 'Joining date precedes issue date',
    recommendation: 'Ask the company to confirm both dates.',
  },
  'DATE-002': {
    category: 'dates', severity: 'high', title: 'Issue date is in the future',
    recommendation: 'Check the extracted date; a future issue date is a strong anomaly.',
  },
  'DATE-003': {
    category: 'dates', severity: 'medium', title: 'Joining date unusually far from issue date',
    recommendation: 'Confirm the joining timeline with the company.',
  },
  'DATE-004': {
    category: 'dates', severity: 'low', title: 'Offer is more than three years old',
    recommendation: 'Older offers may no longer be valid; confirm they are still current.',
  },
  'MAIL-001': {
    category: 'issuer', severity: 'high', title: 'Issued from a free webmail address',
    recommendation: 'Legitimate employers rarely issue offers from free email services. Contact the company through its official website.',
  },
  'MAIL-002': {
    category: 'issuer', severity: 'high', title: "Issuer domain differs from the company's verified domain",
    recommendation: "Contact the company through its verified domain to confirm the sender.",
  },
  'MAIL-003': {
    category: 'issuer', severity: 'high', title: 'Look-alike domain of a verified company',
    recommendation: 'Treat with caution: look-alike domains are a common impersonation technique.',
  },
  'MAIL-004': {
    category: 'issuer', severity: 'low', title: 'No issuer email address found',
    recommendation: 'The sender cannot be checked automatically; request company confirmation.',
  },
  'CO-001': {
    category: 'company', severity: 'medium', title: 'Company not registered on OfferTrust',
    recommendation: 'Independent confirmation is not yet available for this company.',
  },
  'CO-002': {
    category: 'company', severity: 'low', title: 'Company not yet verified',
    recommendation: 'The company has registered but has not completed verification.',
  },
  'CO-003': {
    category: 'company', severity: 'high', title: 'Matches a verified fraud registry entry',
    recommendation: 'Review the registry finding before proceeding.',
  },
  'REF-001': {
    category: 'reference', severity: 'high', title: 'Offer reference not recognised by the company',
    recommendation: 'The company issues references through OfferTrust and has no record of this one. Request confirmation.',
  },
  'REF-002': {
    category: 'reference', severity: 'high', title: "Details differ from the company's reference record",
    recommendation: 'Ask the company to confirm the differing details.',
  },
  'REF-003': {
    category: 'reference', severity: 'info', title: 'Offer reference recognised',
    recommendation: 'A positive signal. Company confirmation is still required for verification.',
  },
  'REF-004': {
    category: 'reference', severity: 'low', title: 'No offer reference number',
    recommendation: 'Ask the employer for an offer reference to enable independent checks.',
  },
  'REF-005': {
    category: 'reference', severity: 'high', title: 'Offer reference belongs to another company',
    recommendation: 'The reference was issued by a different company than the one named in the letter.',
  },
  'REF-006': {
    category: 'reference', severity: 'high', title: 'Offer reference was revoked',
    recommendation: 'The issuing company revoked this reference. Contact the company.',
  },
  'DOC-001': {
    category: 'document', severity: 'medium', title: 'Key offer details missing',
    recommendation: 'Review the extracted details and add missing information.',
  },
  'DOC-002': {
    category: 'document', severity: 'low', title: 'Low extraction confidence',
    recommendation: 'Check the extracted details carefully; automated reading was uncertain.',
  },
  'DOC-003': {
    category: 'document', severity: 'medium', title: 'Editing software in document metadata',
    recommendation: 'The file was produced or modified with editing tools. Request company confirmation.',
  },
  'DOC-004': {
    category: 'document', severity: 'medium', title: 'Modified long after creation',
    recommendation: 'Request the original document from the company.',
  },
  'DOC-005': {
    category: 'document', severity: 'info', title: 'Embedded digital signature detected',
    recommendation: 'The signature was detected but not cryptographically validated by OfferTrust.',
  },
  'DOC-006': {
    category: 'document', severity: 'medium', title: 'Candidate name differs from account holder',
    recommendation: 'Make sure you are uploading your own offer letter.',
  },
  'COR-001': {
    category: 'document', severity: 'medium', title: 'Key values changed after automated extraction',
    recommendation: 'Manual corrections are recorded. Company confirmation will settle the correct values.',
  },
  'CONF-001': {
    category: 'confirmation', severity: 'high', title: 'Company disputed this offer',
    recommendation: 'The issuing company recorded a dispute. A moderator may review the case.',
  },
} as const satisfies Record<string, RuleDefinition>;

export type RuleId = keyof typeof RULE_CATALOG;

export const SEVERITY_WEIGHT: Record<Severity, number> = { info: 0, low: 5, medium: 15, high: 35 };
export const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, info: 3 };
