import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionButton, ReasonActionDialog } from '@/components/actions';
import { CaseTimeline } from '@/components/fraud/case-timeline';
import { AppealDecisionForm, EvidenceUploader, PublishRegistryForm } from '@/components/fraud/fraud-forms';
import { CaseStatusBadge, RiskBadge, StatusBadge, VerificationBadge } from '@/components/status';
import { PageHeader } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader, DetailList } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS, FRAUD_ENTITY_LABELS, FRAUD_STATUS_INFO, minimumReasonLength, moderatorTransitions } from '@/lib/domain/fraud-workflow';
import { formatDateTime, shortHash } from '@/lib/format';
import { uuidSchema } from '@/lib/validation/schemas';
import { addCaseNote, assignCase, transitionCase, withdrawRegistryEntry } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Investigation' };

export default async function CaseWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const { supabase, userId } = await requirePageSession(['moderator']);
  const report = unwrap(await supabase.from('fraud_reports')
    .select('*, reporter:profiles!fraud_reports_reporter_id_fkey(full_name, email, role), assignee:profiles!fraud_reports_assigned_moderator_id_fkey(full_name), companies(name, verification_status)')
    .eq('id', id).maybeSingle());
  if (!report) notFound();
  const [evidence, events, appeals, registry, document] = await Promise.all([
    supabase.from('fraud_evidence').select('*, uploader:profiles!fraud_evidence_uploaded_by_fkey(full_name)').eq('report_id', id).order('created_at'),
    supabase.from('fraud_investigations').select('*, actor:profiles!fraud_investigations_actor_id_fkey(full_name)').eq('report_id', id).order('created_at'),
    supabase.from('fraud_appeals').select('*, appellant:profiles!fraud_appeals_appellant_id_fkey(full_name)').eq('report_id', id).order('created_at', { ascending: false }),
    supabase.from('fraud_registry').select('*').eq('report_id', id).maybeSingle(),
    report.related_document_id
      ? supabase.from('offer_documents').select('id, original_filename, verification_status, risk_level, risk_score').eq('id', report.related_document_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const files = unwrap(evidence);
  const entry = unwrap(registry);
  const linkedDocument = unwrap(document);
  const transitions = moderatorTransitions(report.status).map((status) => ({ value: status, label: FRAUD_STATUS_INFO[status].label }));

  return (
    <>
      <p className="mb-3 text-sm"><Link href="/app/admin/cases" className="font-medium text-navy-700 hover:underline">← All investigations</Link></p>
      <PageHeader eyebrow={report.case_number} title={report.title} description={FRAUD_STATUS_INFO[report.status].description}
        actions={
          <>
            <CaseStatusBadge status={report.status} />
            {report.assigned_moderator_id !== userId && report.status !== 'closed' ? (
              <ActionButton action={assignCase.bind(null, report.id, userId)} label="Assign to me" successMessage="Case assigned to you." />
            ) : null}
            {transitions.length > 0 ? (
              <ReasonActionDialog action={transitionCase.bind(null, report.id)} triggerLabel="Change status" triggerVariant="primary" title="Update case status"
                description="Decisions (substantiated, unsubstantiated, inconclusive) require a documented reason of at least 20 characters and are shared with the parties."
                options={transitions} optionLabel="New status" minLength={Math.min(...moderatorTransitions(report.status).map(minimumReasonLength))} confirmLabel="Update status" successMessage="Case updated." />
            ) : null}
          </>
        } />
      {report.status === 'appealed' ? <Alert tone="warning" className="mb-6" title="Appeal pending">Resolve the appeal below. It must be decided by a moderator other than the original decision maker.</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Allegation" description="Unverified until substantiated" />
            <CardBody className="space-y-4">
              <DetailList items={[
                { label: 'Reporter', value: `${report.reporter?.full_name} (${report.reporter?.email})` },
                { label: 'Assigned to', value: report.assignee?.full_name ?? 'Unassigned' },
                { label: 'Entity', value: `${FRAUD_ENTITY_LABELS[report.entity_type]}: ${report.entity_reference}` },
                { label: 'Category', value: FRAUD_CATEGORY_LABELS[report.category] },
                { label: 'Company concerned', value: report.companies?.name ?? '—' },
                { label: 'Submitted', value: formatDateTime(report.created_at) },
              ]} />
              <p className="whitespace-pre-line text-sm text-slate-800">{report.description}</p>
              {report.decision_summary ? <Alert tone="info" title={`Decision recorded ${formatDateTime(report.decided_at)}`}>{report.decision_summary}</Alert> : null}
            </CardBody>
          </Card>
          {linkedDocument ? (
            <Card>
              <CardHeader title="Linked offer document" action={<Link href={`/app/admin/documents/${linkedDocument.id}`} className="text-sm font-medium text-navy-700 underline">Inspect document</Link>} />
              <CardBody className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium">{linkedDocument.original_filename}</span>
                <VerificationBadge status={linkedDocument.verification_status} />
                <RiskBadge level={linkedDocument.risk_level} score={linkedDocument.risk_score} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Investigation record" description="All events, including internal notes"
              action={<ReasonActionDialog action={addCaseNote.bind(null, report.id)} triggerLabel="Add note" title="Add a case note" reasonLabel="Note" minLength={3}
                options={[{ value: 'internal', label: 'Internal (moderators only)' }, { value: 'parties', label: 'Visible to the parties' }]} optionLabel="Visibility" confirmLabel="Add note" successMessage="Note added." />} />
            <CaseTimeline events={unwrap(events)} showActors />
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Evidence" description={`${files.length} file(s)`} />
            <CardBody className="space-y-4">
              <ul className="space-y-3">
                {files.map((file) => (
                  <li key={file.id} className="text-sm">
                    <a href={`/api/files/evidence/${file.id}`} target="_blank" rel="noopener noreferrer" className="font-medium text-navy-700 underline">{file.original_filename}</a>
                    <span className="block text-xs text-slate-600">{file.description ?? ''} · by {file.uploader?.full_name} · {formatDateTime(file.created_at)}</span>
                    <span className="block font-mono text-xs text-slate-500">SHA-256 {shortHash(file.sha256, 20)}</span>
                  </li>
                ))}
              </ul>
              {['submitted', 'under_review', 'additional_evidence_required', 'appealed'].includes(report.status) ? <EvidenceUploader reportId={report.id} /> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Verified fraud registry" />
            <CardBody className="space-y-3">
              {entry ? (
                <>
                  <div className="flex flex-wrap items-center gap-2"><StatusBadge status={entry.status} /><StatusBadge status={entry.appeal_status} label={`Appeal: ${entry.appeal_status.replace(/_/g, ' ')}`} /></div>
                  <p className="text-sm text-slate-700">{entry.public_entity_reference}</p>
                  <Link href={`/registry/${entry.case_number}`} className="text-sm font-medium text-navy-700 underline">View public entry</Link>
                  {entry.status !== 'withdrawn' ? (
                    <ReasonActionDialog action={withdrawRegistryEntry.bind(null, entry.id)} triggerLabel="Withdraw entry" title="Withdraw registry entry" minLength={20} variant="danger" confirmLabel="Withdraw" successMessage="Entry withdrawn." />
                  ) : null}
                </>
              ) : report.status === 'substantiated' ? (
                <PublishRegistryForm reportId={report.id} defaultReference={report.entity_reference}
                  evidence={files.map((file) => ({ id: file.id, original_filename: file.original_filename, sha256: file.sha256 }))} />
              ) : <p className="text-sm text-slate-600">Only substantiated findings can be published.</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Appeals" />
            <CardBody className="space-y-4">
              {unwrap(appeals).length === 0 ? <p className="text-sm text-slate-600">No appeals.</p> : unwrap(appeals).map((appeal) => (
                <div key={appeal.id} className="space-y-1 text-sm">
                  <div className="flex items-center gap-2"><StatusBadge status={appeal.status} /><span className="text-slate-600">by {appeal.appellant?.full_name} · {formatDateTime(appeal.created_at)}</span></div>
                  <p className="text-slate-800">{appeal.grounds}</p>
                  {appeal.decision_reason ? <p className="text-slate-600">Decision: {appeal.decision_reason}</p> : null}
                  {appeal.status === 'pending' ? <AppealDecisionForm appealId={appeal.id} originalStatus={appeal.original_status} /> : null}
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
