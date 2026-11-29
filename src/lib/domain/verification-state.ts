/**
 * Offer verification states. The database enforces the same transition table with a trigger
 * (private.verification_transition_allowed); tests/db asserts both definitions agree.
 */
import type { Enums } from '@/types/database';

export type VerificationStatus = Enums<'verification_status'>;

export const VERIFICATION_STATUSES: readonly VerificationStatus[] = ['pending', 'processing', 'verified', 'flagged', 'rejected'];

export const VERIFICATION_TRANSITIONS: Readonly<Record<VerificationStatus, readonly VerificationStatus[]>> = {
  pending: ['processing', 'verified', 'flagged', 'rejected'],
  processing: ['pending', 'flagged', 'verified', 'rejected'],
  flagged: ['processing', 'pending', 'verified', 'rejected'],
  verified: ['rejected'],
  rejected: [],
};

export function canTransitionVerification(from: VerificationStatus, to: VerificationStatus): boolean {
  return from === to || VERIFICATION_TRANSITIONS[from].includes(to);
}

export const VERIFICATION_STATUS_INFO: Readonly<Record<VerificationStatus, { label: string; description: string; tone: StatusTone }>> = {
  pending: { label: 'Pending', description: 'Awaiting verification.', tone: 'pending' },
  processing: { label: 'Processing', description: 'The document is being analysed.', tone: 'info' },
  verified: {
    label: 'Verified',
    description: 'Authenticity confirmed through reliable evidence: an authorised company confirmation.',
    tone: 'success',
  },
  flagged: { label: 'Flagged', description: 'Suspicious inconsistencies were identified.', tone: 'warning' },
  rejected: { label: 'Rejected', description: 'An authorised review established that the document is invalid.', tone: 'danger' },
};

export type StatusTone = 'neutral' | 'info' | 'pending' | 'success' | 'warning' | 'danger';

/** Only authoritative evidence can verify an offer; automated analysis never can. */
export function isAuthoritativeOutcome(status: VerificationStatus): boolean {
  return status === 'verified' || status === 'rejected';
}
