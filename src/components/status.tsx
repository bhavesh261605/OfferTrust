import { FRAUD_STATUS_INFO, type FraudCaseStatus } from '@/lib/domain/fraud-workflow';
import { VERIFICATION_STATUS_INFO, type StatusTone, type VerificationStatus } from '@/lib/domain/verification-state';
import { humanize } from '@/lib/format';
import type { Enums } from '@/types/database';
import { Badge } from './ui/display';

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const info = VERIFICATION_STATUS_INFO[status];
  return <Badge tone={info.tone} title={info.description}>{info.label}</Badge>;
}

export function RiskBadge({ level, score }: { level: Enums<'risk_level'> | null; score?: number | null }) {
  if (!level) return <Badge tone="neutral">Not analysed</Badge>;
  const tone: Record<Enums<'risk_level'>, StatusTone> = { low: 'success', medium: 'pending', high: 'danger' };
  return <Badge tone={tone[level]}>{humanize(level)} risk{score != null ? ` · ${score}` : ''}</Badge>;
}

export function CaseStatusBadge({ status }: { status: FraudCaseStatus }) {
  const info = FRAUD_STATUS_INFO[status];
  return <Badge tone={info.tone} title={info.description}>{info.label}</Badge>;
}

const COMPANY_TONES: Record<Enums<'company_verification_status'>, StatusTone> = {
  verified: 'success', pending: 'pending', unverified: 'neutral', rejected: 'danger', suspended: 'danger',
};

export function CompanyStatusBadge({ status }: { status: Enums<'company_verification_status'> }) {
  return <Badge tone={COMPANY_TONES[status]}>{status === 'verified' ? 'Verified company' : humanize(status)}</Badge>;
}

const GENERIC_TONES: Record<string, StatusTone> = {
  pending: 'pending', awaiting_company: 'pending', active: 'success', approved: 'success', confirmed: 'success', issued: 'info',
  rejected: 'danger', disputed: 'danger', revoked: 'neutral', cancelled: 'neutral', removed: 'neutral', expired: 'neutral',
  more_info_required: 'warning', published: 'danger', under_appeal: 'warning', withdrawn: 'neutral', none: 'neutral',
  decision_upheld: 'neutral', decision_overturned: 'warning', granted: 'success', suspended: 'danger',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={GENERIC_TONES[status] ?? (status.startsWith('denied') ? 'danger' : 'neutral')}>{label ?? humanize(status)}</Badge>;
}
