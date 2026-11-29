import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReasonActionDialog } from '@/components/actions';
import { CaseTimeline } from '@/components/fraud/case-timeline';
import { EvidenceUploader } from '@/components/fraud/fraud-forms';
import { CaseStatusBadge, StatusBadge } from '@/components/status';
import { EmptyState, PageHeader } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader, DetailList } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS, FRAUD_ENTITY_LABELS, FRAUD_STATUS_INFO } from '@/lib/domain/fraud-workflow';
import { formatDateTime, shortHash } from '@/lib/format';
import { uuidSchema } from '@/lib/validation/schemas';
import { submitAppeal } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { FileSearch } from 'lucide-react';

export const metadata: Metadata = { title: 'Fraud case' };

const OPEN_FOR_EVIDENCE = ['submitted', 'under_review', 'additional_evidence_required', 'appealed'];

export default async function ReportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const { supabase, userId } = await requirePageSession(['candidate', 'hr', 'company_admin', 'moderator']);
  const report = unwrap(await supabase.from('fraud_reports').select('*').eq('id', id).eq('reporter_id', userId).maybeSingle());
  if (!report) notFound();
  const [evidence, events, appeals, registry] = await Promise.all([
    supabase.from('fraud_evidence').select('*').eq('report_id', id).order('created_at'),
    supabase.from('fraud_investigations').select('*').eq('report_id', id).order('created_at'),
    supabase.from('fraud_appeals').select('*').eq('report_id', id).order('created_at', { ascending: false }),
    supabase.from('fraud_registry').select('case_number, status').eq('report_id', id).maybeSingle(),
  ]);
  const files = unwrap(evidence);
  const canAppeal = ['unsubstantiated', 'inconclusive'].includes(report.status);
  const published = unwrap(registry);

  return (
    <>
      <p className="mb-3 text-sm"><Link href="/app/reports" className="font-medium text-navy-700 hover:underline">← All reports</Link></p>
      <PageHeader eyebrow={report.case_number} title={report.title} actions={<CaseStatusBadge status={report.status} />}
        description={FRAUD_STATUS_INFO[report.status].description} />
      {report.status === 'additional_evidence_required' ? (
        <Alert tone="warning" className="mb-6" title="The moderator requested more evidence">Upload it below; the case returns to review automatically.</Alert>
      ) : null}
      {published && published.status !== 'withdrawn' ? (
        <Alert tone="danger" className="mb-6" title="Published finding">This case is listed in the <Link href={`/registry/${published.case_number}`} className="font-medium underline">verified fraud registry</Link>.</Alert>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Report" />
            <CardBody className="space-y-4">
              <DetailList items={[
                { label: 'Entity', value: `${FRAUD_ENTITY_LABELS[report.entity_type]}: ${report.entity_reference}` },
                { label: 'Category', value: FRAUD_CATEGORY_LABELS[report.category] },
                { label: 'Submitted', value: formatDateTime(report.created_at) },
                { label: 'Linked offer', value: report.related_document_id ? <Link href={`/app/offers/${report.related_document_id}`} className="text-navy-700 underline">View document</Link> : '—' },
              ]} />
              <p className="whitespace-pre-line text-sm text-slate-800">{report.description}</p>
              {report.decision_summary ? <Alert tone="info" title="Moderator decision">{report.decision_summary}</Alert> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Investigation timeline" description="Updates visible to the parties" />
            <CaseTimeline events={unwrap(events)} showActors={false} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Evidence" description={`${files.length} file(s)`} />
            <CardBody className="space-y-4">
              {files.length === 0 ? <EmptyState icon={FileSearch} title="No evidence yet" /> : (
                <ul className="space-y-2">
                  {files.map((file) => (
                    <li key={file.id} className="text-sm">
                      <a href={`/api/files/evidence/${file.id}`} target="_blank" rel="noopener noreferrer" className="font-medium text-navy-700 underline">{file.original_filename}</a>
                      <span className="block font-mono text-xs text-slate-500">SHA-256 {shortHash(file.sha256, 16)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {OPEN_FOR_EVIDENCE.includes(report.status) ? <EvidenceUploader reportId={report.id} /> : null}
            </CardBody>
          </Card>
          {canAppeal || unwrap(appeals).length > 0 ? (
            <Card>
              <CardHeader title="Appeal" />
              <CardBody className="space-y-3">
                {unwrap(appeals).map((appeal) => (
                  <div key={appeal.id} className="text-sm"><StatusBadge status={appeal.status} /> <span className="text-slate-600">{formatDateTime(appeal.created_at)}</span>
                    {appeal.decision_reason ? <p className="mt-1 text-slate-700">{appeal.decision_reason}</p> : null}</div>
                ))}
                {canAppeal ? (
                  <ReasonActionDialog action={submitAppeal.bind(null, report.id)} triggerLabel="Appeal this decision" title="Appeal the decision"
                    description="A different moderator will review your appeal." reasonLabel="Grounds for appeal" minLength={20} confirmLabel="Submit appeal"
                    successMessage="Appeal submitted." />
                ) : null}
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
