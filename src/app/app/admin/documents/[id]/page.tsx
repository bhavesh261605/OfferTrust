import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReasonActionDialog } from '@/components/actions';
import { AnalysisCard, ExtractedDetails, OfferSummary, VerificationHistory } from '@/components/offers/offer-detail';
import { CaseStatusBadge } from '@/components/status';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/display';
import { Card, CardHeader } from '@/components/ui/primitives';
import { uuidSchema } from '@/lib/validation/schemas';
import { moderateDocument } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { loadOfferDetail } from '@/server/queries/offers';

export const metadata: Metadata = { title: 'Review offer' };

const OPTIONS = [
  { value: 'rejected', label: 'Reject — document established as invalid' },
  { value: 'flagged', label: 'Keep flagged — further verification needed' },
  { value: 'pending', label: 'Clear flag — return to pending verification' },
];

export default async function AdminDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const { supabase } = await requirePageSession(['moderator']);
  const detail = await loadOfferDetail(supabase, id);
  if (!detail) notFound();
  const [owner, reports] = await Promise.all([
    supabase.from('profiles').select('full_name, email').eq('id', detail.document.owner_id).maybeSingle(),
    supabase.from('fraud_reports').select('id, case_number, status, title').eq('related_document_id', id),
  ]);
  const status = detail.document.verification_status;

  return (
    <>
      <p className="mb-3 text-sm"><Link href="/app/admin/documents" className="font-medium text-navy-700 hover:underline">← Review queue</Link></p>
      <PageHeader title={detail.document.original_filename} description={`Uploaded by ${unwrap(owner)?.full_name ?? 'unknown'} (${unwrap(owner)?.email ?? ''})`}
        actions={
          <>
            <a href={`/api/files/offer/${id}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'secondary', size: 'sm' })}><Download aria-hidden="true" />Open file</a>
            {status !== 'rejected' ? (
              <ReasonActionDialog action={moderateDocument.bind(null, id)} triggerLabel="Record decision" triggerVariant="primary" title="Moderation decision"
                options={OPTIONS.filter((option) => option.value !== status)} minLength={20} confirmLabel="Record decision" successMessage="Decision recorded." />
            ) : null}
          </>
        } />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <OfferSummary detail={detail} />
          <Card>
            <CardHeader title="Related fraud cases" />
            <ul className="divide-y divide-slate-100">
              {unwrap(reports).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No reports reference this document.</li> : unwrap(reports).map((report) => (
                <li key={report.id} className="flex items-center gap-2 px-5 py-3 text-sm">
                  <Link href={`/app/admin/cases/${report.id}`} className="font-medium text-navy-700 underline">{report.case_number}</Link><CaseStatusBadge status={report.status} /><span className="text-slate-600">{report.title}</span>
                </li>
              ))}
            </ul>
          </Card>
          <VerificationHistory detail={detail} />
        </div>
        <div className="space-y-6">
          <AnalysisCard detail={detail} />
          <ExtractedDetails detail={detail} />
        </div>
      </div>
    </>
  );
}
