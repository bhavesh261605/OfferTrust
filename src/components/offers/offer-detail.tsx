import { AlertTriangle, CheckCircle2, Copy, Fingerprint, Info, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import type { Finding, Severity } from '@/lib/domain/risk/types';
import { formatBytes, formatDate, formatDateTime, formatMoney, humanize, shortHash } from '@/lib/format';
import type { OfferDetail } from '@/server/queries/offers';
import { RiskBadge, StatusBadge, VerificationBadge } from '../status';
import { Badge, DataTable, EmptyState, Td } from '../ui/display';
import { Alert, Card, CardBody, CardHeader, DetailList } from '../ui/primitives';

const SEVERITY: Record<Severity, { label: string; tone: 'danger' | 'pending' | 'neutral' | 'info'; icon: typeof AlertTriangle }> = {
  high: { label: 'High', tone: 'danger', icon: ShieldAlert },
  medium: { label: 'Medium', tone: 'pending', icon: AlertTriangle },
  low: { label: 'Low', tone: 'neutral', icon: Info },
  info: { label: 'Info', tone: 'info', icon: CheckCircle2 },
};

export function FindingsList({ findings }: { findings: Finding[] }) {
  if (findings.length === 0) {
    return <EmptyState icon={CheckCircle2} title="No anomalies detected" description="No rule produced a finding. This is not proof of authenticity; company confirmation is still required." />;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {findings.map((finding) => {
        const meta = SEVERITY[finding.severity];
        const Icon = meta.icon;
        return (
          <li key={`${finding.ruleId}-${finding.evidence}`} className="flex gap-3 px-5 py-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-slate-500" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium text-slate-900">{finding.title}</p>
                <Badge tone={meta.tone}>{meta.label}</Badge>
                <span className="font-mono text-xs text-slate-500">{finding.ruleId}</span>
              </div>
              <p className="mt-1 text-sm text-slate-700">{finding.description}</p>
              <p className="mt-1 text-sm text-slate-600"><span className="font-medium">Next step:</span> {finding.recommendation}</p>
              <p className="mt-1 text-xs text-slate-500">Evidence: <span className="font-mono">{finding.evidence}</span> · Detected {formatDateTime(finding.detectedAt)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function OfferSummary({ detail }: { detail: OfferDetail }) {
  const { document, fingerprint } = detail;
  return (
    <Card>
      <CardHeader title="Document" description="File integrity and status" />
      <CardBody>
        <DetailList columns={3} items={[
          { label: 'Verification status', value: <VerificationBadge status={document.verification_status} /> },
          { label: 'Automated risk', value: <RiskBadge level={document.risk_level} score={document.risk_score} /> },
          { label: 'Processing', value: humanize(document.processing_status) },
          { label: 'File', value: `${document.original_filename} · ${formatBytes(document.size_bytes)}` },
          { label: 'Uploaded', value: formatDateTime(document.created_at) },
          { label: 'Document ID', value: <span className="font-mono text-xs">{document.id}</span> },
        ]} />
        {fingerprint ? (
          <div className="mt-5 rounded-md bg-slate-50 px-4 py-3">
            <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500"><Fingerprint className="size-4" aria-hidden="true" />SHA-256 fingerprint (computed on the server)</p>
            <p className="mt-1 break-all font-mono text-xs text-slate-800">{fingerprint.sha256}</p>
          </div>
        ) : null}
        {document.duplicate_of ? (
          <Alert tone="warning" className="mt-4" title="Exact duplicate">
            You uploaded identical bytes before: <Link href={`/app/offers/${document.duplicate_of}`} className="font-medium underline">document {document.duplicate_of.slice(0, 8)}</Link>.
          </Alert>
        ) : null}
        {document.processing_error ? <Alert tone="warning" className="mt-4" title="Processing note">{document.processing_error}</Alert> : null}
      </CardBody>
    </Card>
  );
}

const MONEY_FIELDS = new Set(['annual_ctc', 'fixed_compensation', 'variable_compensation', 'bonus']);
const DETAIL_FIELDS: [string, string][] = [
  ['candidate_name', 'Candidate'], ['company_name', 'Company'], ['job_title', 'Job title'], ['department', 'Department'],
  ['annual_ctc', 'Annual CTC'], ['fixed_compensation', 'Fixed'], ['variable_compensation', 'Variable'], ['bonus', 'Bonus'],
  ['issue_date', 'Issue date'], ['joining_date', 'Joining date'], ['offer_reference', 'Offer reference'], ['signatory', 'Signatory'],
  ['issuer_email', 'Issuer email'],
];

export function ExtractedDetails({ detail, actions }: { detail: OfferDetail; actions?: React.ReactNode }) {
  const current = detail.versions[0];
  return (
    <Card>
      <CardHeader title="Extracted details"
        description={current ? `Version ${current.version} · ${current.source === 'automated' ? `automated (${current.provider}, ${current.confidence ?? 0}% confidence)` : 'corrected by candidate'}` : 'Not available yet'}
        action={actions} />
      <CardBody>
        <Alert tone="info" className="mb-4">Extracted data describes what the document says. It is not proof of authenticity.</Alert>
        {current ? (
          <DetailList columns={3} items={DETAIL_FIELDS.map(([key, label]) => {
            const value = current[key as keyof typeof current] as string | number | null;
            return {
              label,
              value: value == null ? '—' : MONEY_FIELDS.has(key) ? formatMoney(Number(value), current.currency) : key.endsWith('_date') ? formatDate(String(value)) : String(value),
            };
          })} />
        ) : <p className="text-sm text-slate-600">No details have been extracted yet.</p>}
        {detail.versions.length > 1 ? (
          <details className="mt-5">
            <summary className="cursor-pointer text-sm font-medium text-navy-700">Correction history ({detail.versions.length} versions)</summary>
            <DataTable caption="Extraction versions" headers={['Version', 'Source', 'Annual CTC', 'Candidate', 'Saved']} className="mt-3">
              {detail.versions.map((version) => (
                <tr key={version.id}>
                  <Td>v{version.version}</Td>
                  <Td>{version.source === 'automated' ? `Automated (${version.provider})` : 'Candidate correction'}</Td>
                  <Td>{formatMoney(version.annual_ctc, version.currency)}</Td>
                  <Td>{version.candidate_name ?? '—'}</Td>
                  <Td>{formatDateTime(version.created_at)}</Td>
                </tr>
              ))}
            </DataTable>
          </details>
        ) : null}
      </CardBody>
    </Card>
  );
}

export function AnalysisCard({ detail }: { detail: OfferDetail }) {
  const analysis = detail.analysis;
  return (
    <Card>
      <CardHeader title="Automated analysis"
        description={analysis ? `Engine ${analysis.engine_version} · ${formatDateTime(analysis.created_at)}` : 'Pending'}
        action={analysis ? <RiskBadge level={analysis.risk_level} score={analysis.risk_score} /> : null} />
      {analysis ? <FindingsList findings={analysis.findings} /> : <CardBody><p className="text-sm text-slate-600">Analysis has not run yet.</p></CardBody>}
    </Card>
  );
}

export function VerificationHistory({ detail }: { detail: OfferDetail }) {
  if (detail.requests.length === 0 && detail.evidence.length === 0) {
    return (
      <Card>
        <CardHeader title="Verification evidence" />
        <EmptyState icon={Copy} title="No confirmation requested yet" description="Ask the issuing company to confirm this offer. Only an authorised confirmation can mark it Verified." />
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader title="Verification evidence" description="Authoritative confirmations, disputes and moderator decisions" />
      <ul className="divide-y divide-slate-100">
        {detail.evidence.map((item) => (
          <li key={item.id} className="px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={item.evidence_type === 'company_confirmation' ? 'confirmed' : item.evidence_type === 'company_dispute' ? 'disputed' : 'pending'}
                label={humanize(item.evidence_type)} />
              <span className="text-sm text-slate-700">{item.companies?.name ?? 'OfferTrust moderation'} · {formatDateTime(item.created_at)}</span>
            </div>
            {item.confirmed_fields.length > 0 ? <p className="mt-1 text-sm text-slate-700">Confirmed: {item.confirmed_fields.map(humanize).join(', ')}</p> : null}
            {item.notes ? <p className="mt-1 text-sm text-slate-700">“{item.notes}”</p> : null}
            {item.confirmation_code ? (
              <p className="mt-2 text-sm">Confirmation code <Link href={`/verify/${item.confirmation_code}`} className="font-mono font-medium text-navy-700 underline">{item.confirmation_code}</Link> — share it so others can verify this record.</p>
            ) : null}
            {item.document_sha256 ? <p className="mt-1 text-xs text-slate-500">Bound to SHA-256 {shortHash(item.document_sha256, 16)}</p> : null}
          </li>
        ))}
        {detail.requests.filter((request) => request.status === 'awaiting_company').map((request) => (
          <li key={request.id} className="flex flex-wrap items-center gap-2 px-5 py-4">
            <StatusBadge status={request.status} label="Awaiting company" />
            <span className="text-sm text-slate-700">Requested from {request.companies?.name} on {formatDate(request.created_at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
