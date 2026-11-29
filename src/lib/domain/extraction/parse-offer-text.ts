/**
 * Rules-based structured extraction from offer-letter text (output of the OCR / PDF text
 * providers). Extraction is best-effort and is never treated as proof of authenticity:
 * candidates can correct every field and the correction history is retained.
 */
import { cleanValue, detectCurrency, parseAmount, parseDate } from './parsers';

export interface ExtractedOfferFields {
  candidate_name: string | null;
  company_name: string | null;
  job_title: string | null;
  department: string | null;
  currency: string | null;
  annual_ctc: number | null;
  fixed_compensation: number | null;
  variable_compensation: number | null;
  bonus: number | null;
  joining_date: string | null;
  issue_date: string | null;
  signatory: string | null;
  offer_reference: string | null;
  issuer_email: string | null;
  issuer_domain: string | null;
}

export const EXTRACTED_FIELD_KEYS = [
  'candidate_name', 'company_name', 'job_title', 'department', 'currency', 'annual_ctc',
  'fixed_compensation', 'variable_compensation', 'bonus', 'joining_date', 'issue_date',
  'signatory', 'offer_reference', 'issuer_email', 'issuer_domain',
] as const satisfies readonly (keyof ExtractedOfferFields)[];

/** Fields that drive confidence: without them the extraction is of little use. */
const KEY_FIELDS = ['candidate_name', 'company_name', 'job_title', 'annual_ctc', 'issue_date', 'joining_date'] as const;

const LABEL_VALUE = String.raw`\s*[:\-–]\s*([^\n]+)`;

function firstMatch(text: string, patterns: readonly RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = cleanValue(match?.[1]);
    if (value) return value;
  }
  return null;
}

function labelled(labels: string): RegExp {
  return new RegExp(String.raw`(?:^|\n)\s*(?:${labels})${LABEL_VALUE}`, 'i');
}

function amountAfter(text: string, labels: string): number | null {
  const line = text.match(new RegExp(String.raw`(?:${labels})[^\n\d₹$€£]{0,40}([^\n]{0,60})`, 'i'));
  return line?.[1] ? parseAmount(line[1]) : null;
}

const COMPANY_SUFFIX = String.raw`(?:Private Limited|Pvt\.? Ltd\.?|Limited|Ltd\.?|LLP|LLC|Inc\.?|Corporation|Corp\.?|Technologies|Solutions|Systems|Labs)`;

function extractCompany(text: string): string | null {
  return firstMatch(text, [
    labelled('Company(?: Name)?|Employer|Organi[sz]ation'),
    new RegExp(String.raw`\bFor\s+([A-Z][\w&.,' -]{1,80}?${COMPANY_SUFFIX})`),
    new RegExp(String.raw`\bon behalf of\s+([A-Z][\w&.,' -]{1,80}?${COMPANY_SUFFIX})`, 'i'),
    new RegExp(String.raw`\bjoin\s+([A-Z][\w&.,' -]{1,80}?${COMPANY_SUFFIX})`),
    new RegExp(String.raw`(?:^|\n)\s*([A-Z][\w&.,' -]{1,80}?${COMPANY_SUFFIX})\s*(?:\n|$)`),
  ]);
}

function extractCandidate(text: string): string | null {
  return firstMatch(text, [
    labelled('Candidate(?: Name)?|Employee Name|Name of (?:the )?Candidate'),
    /\bDear\s+(?:Mr\.?|Ms\.?|Mrs\.?|Mx\.?|Dr\.?)?\s*([A-Z][A-Za-z.' -]{1,60}?)\s*[,\n]/,
  ]);
}

function extractSignatory(text: string): string | null {
  const block = text.match(/(?:Sincerely|Regards|Yours (?:sincerely|faithfully|truly)|Warm regards|Best regards)[,.]?\s*\n+(?:For\s+[^\n]+\n+)?([A-Z][A-Za-z.' -]{2,60})\s*\n+([^\n]{2,80})?/i);
  if (block?.[1]) {
    const name = cleanValue(block[1]);
    const title = cleanValue(block[2]);
    if (name && !/^for\b/i.test(name)) return title ? `${name}, ${title}`.slice(0, 160) : name;
  }
  return firstMatch(text, [labelled('Authori[sz]ed Signatory|Signatory')]);
}

export function parseOfferText(rawText: string): ExtractedOfferFields {
  const text = rawText.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ');

  const issuerEmail = text.match(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/);
  const reference = firstMatch(text, [
    /\b(?:Offer\s+)?(?:Ref(?:erence)?\.?|Reference)\s*(?:No\.?|Number|#|ID)?\s*[:\-–]?\s*([A-Z0-9][A-Z0-9/-]{3,40})\b/i,
    /\bOffer\s+(?:ID|No\.?|Number)\s*[:\-–]?\s*([A-Z0-9][A-Z0-9/-]{3,40})\b/i,
  ]);

  const issueDateText = firstMatch(text, [
    labelled('Date of Issue|Issue Date|Offer Date|Date'),
    /^\s*([0-9]{1,2}[\s-][A-Za-z]{3,9}[\s-,]+[0-9]{4})\s*$/m,
  ]);
  const joiningDateText = firstMatch(text, [
    labelled('Date of Joining|Joining Date|Start Date|Commencement Date'),
    /\b(?:join(?:ing)?|commence|start)\s+(?:us\s+)?(?:on|from|by)\s+([^\n.]{4,40})/i,
  ]);

  const ctc = amountAfter(text, String.raw`Annual (?:Cost to Company|CTC|Compensation|Package)|Total (?:CTC|Compensation)|Cost to Company|\bCTC\b`);

  return {
    candidate_name: extractCandidate(text),
    company_name: extractCompany(text),
    job_title: firstMatch(text, [
      labelled('Designation|Position|Job Title|Role'),
      /\b(?:position|role|post) of\s+([A-Z][\w&/ -]{2,60}?)(?:\s+(?:at|in|with|on)\b|[,.\n])/i,
    ]),
    department: firstMatch(text, [labelled('Department|Team|Function|Business Unit')]),
    currency: detectCurrency(text),
    annual_ctc: ctc,
    fixed_compensation: amountAfter(text, String.raw`Fixed (?:Pay|Compensation|Component|Salary)|Base (?:Salary|Pay)`),
    variable_compensation: amountAfter(text, String.raw`Variable (?:Pay|Compensation|Component)|Performance (?:Bonus|Pay|Incentive)`),
    bonus: amountAfter(text, String.raw`Joining Bonus|Sign[- ]on Bonus|Signing Bonus|Retention Bonus|Annual Bonus`),
    joining_date: joiningDateText ? parseDate(joiningDateText) : null,
    issue_date: issueDateText ? parseDate(issueDateText) : null,
    signatory: extractSignatory(text),
    offer_reference: reference ? reference.toUpperCase() : null,
    issuer_email: issuerEmail ? issuerEmail[0].toLowerCase() : null,
    issuer_domain: issuerEmail?.[1] ? issuerEmail[1].toLowerCase() : null,
  };
}

/** 0-100 score combining field coverage with the provider's own confidence. */
export function extractionConfidence(fields: ExtractedOfferFields, providerConfidence: number): number {
  const found = KEY_FIELDS.filter((key) => fields[key] !== null).length;
  const coverage = found / KEY_FIELDS.length;
  const provider = Math.min(Math.max(providerConfidence, 0), 100) / 100;
  return Math.round(coverage * provider * 10000) / 100;
}

export function missingKeyFields(fields: Partial<ExtractedOfferFields>): string[] {
  return KEY_FIELDS.filter((key) => fields[key] === null || fields[key] === undefined);
}
