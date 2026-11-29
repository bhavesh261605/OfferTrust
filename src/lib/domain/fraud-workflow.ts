/**
 * Fraud investigation workflow. Mirrors private.fraud_transition_allowed in the database,
 * which is the authority; tests/db asserts both definitions agree.
 */
import type { Enums } from '@/types/database';
import type { StatusTone } from './verification-state';

export type FraudCaseStatus = Enums<'fraud_case_status'>;

export const FRAUD_CASE_STATUSES: readonly FraudCaseStatus[] = [
  'submitted', 'under_review', 'additional_evidence_required', 'substantiated',
  'unsubstantiated', 'inconclusive', 'appealed', 'closed',
];

export const FRAUD_TRANSITIONS: Readonly<Record<FraudCaseStatus, readonly FraudCaseStatus[]>> = {
  submitted: ['under_review', 'closed'],
  under_review: ['additional_evidence_required', 'substantiated', 'unsubstantiated', 'inconclusive'],
  additional_evidence_required: ['under_review', 'inconclusive', 'closed'],
  substantiated: ['appealed', 'closed'],
  unsubstantiated: ['appealed', 'closed'],
  inconclusive: ['under_review', 'appealed', 'closed'],
  appealed: ['substantiated', 'unsubstantiated', 'inconclusive'],
  closed: [],
};

export const DECISION_STATUSES: readonly FraudCaseStatus[] = ['substantiated', 'unsubstantiated', 'inconclusive'];

export function canTransitionCase(from: FraudCaseStatus, to: FraudCaseStatus): boolean {
  return from === to || FRAUD_TRANSITIONS[from].includes(to);
}

/** Transitions a moderator may apply directly (appeals are opened by parties and resolved separately). */
export function moderatorTransitions(from: FraudCaseStatus): FraudCaseStatus[] {
  if (from === 'appealed') return [];
  return FRAUD_TRANSITIONS[from].filter((status) => status !== 'appealed');
}

export function minimumReasonLength(to: FraudCaseStatus): number {
  return DECISION_STATUSES.includes(to) ? 20 : 10;
}

export const FRAUD_STATUS_INFO: Readonly<Record<FraudCaseStatus, { label: string; tone: StatusTone; description: string }>> = {
  submitted: { label: 'Submitted', tone: 'pending', description: 'Awaiting moderator review. This is an unverified allegation.' },
  under_review: { label: 'Under review', tone: 'info', description: 'A moderator is investigating.' },
  additional_evidence_required: { label: 'Evidence requested', tone: 'warning', description: 'The moderator needs more evidence from the reporter.' },
  substantiated: { label: 'Substantiated', tone: 'danger', description: 'The investigation found the allegation supported by evidence.' },
  unsubstantiated: { label: 'Unsubstantiated', tone: 'neutral', description: 'The evidence did not support the allegation.' },
  inconclusive: { label: 'Inconclusive', tone: 'neutral', description: 'The evidence was insufficient to reach a finding.' },
  appealed: { label: 'Under appeal', tone: 'warning', description: 'A party has appealed the decision.' },
  closed: { label: 'Closed', tone: 'neutral', description: 'The case is closed.' },
};

export const FRAUD_CATEGORY_LABELS: Readonly<Record<Enums<'fraud_category'>, string>> = {
  fake_offer_letter: 'Fake offer letter',
  fake_recruiter: 'Fake recruiter',
  company_impersonation: 'Company impersonation',
  manipulated_salary: 'Manipulated salary details',
  fraudulent_communication: 'Fraudulent recruitment communication',
  unauthorized_branding: 'Unauthorised use of company branding',
  suspicious_duplicate: 'Suspicious duplicate offer',
};

export const FRAUD_ENTITY_LABELS: Readonly<Record<Enums<'fraud_entity_type'>, string>> = {
  offer_document: 'Offer document',
  company: 'Company',
  recruiter: 'Recruiter',
  email_domain: 'Email domain',
  website: 'Website',
};
