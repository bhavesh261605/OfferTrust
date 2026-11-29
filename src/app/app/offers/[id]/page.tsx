import { Download, ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AnalysisCard, ExtractedDetails, OfferSummary, VerificationHistory } from '@/components/offers/offer-detail';
import { CorrectionForm, ImportCompensationButton, ProcessingPoller, RequestVerificationForm } from '@/components/offers/offer-forms';
import { buttonVariants } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/display';
import { Alert } from '@/components/ui/primitives';
import { uuidSchema } from '@/lib/validation/schemas';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { loadOfferDetail } from '@/server/queries/offers';

export const metadata: Metadata = { title: 'Offer details' };

export default async function OfferDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const { supabase } = await requirePageSession(['candidate']);
  const detail = await loadOfferDetail(supabase, id);
  if (!detail) notFound();

  const { document } = detail;
  const processing = ['queued', 'processing'].includes(document.processing_status);
  const final = ['verified', 'rejected'].includes(document.verification_status);
  const hasOpenRequest = detail.requests.some((request) => request.status === 'awaiting_company');
  const companies = processing || final || hasOpenRequest ? [] : unwrap(
    await supabase.from('companies').select('id, name, email_domain').eq('verification_status', 'verified').order('name').limit(200),
  );
  const current = detail.versions[0];
  const currentValues: Record<string, string | number | null> = current ? { ...current } as unknown as Record<string, string | number | null> : {};

  return (
    <>
      <p className="mb-3 text-sm"><Link href="/app/offers" className="font-medium text-navy-700 hover:underline">← All offers</Link></p>
      <PageHeader
        title={document.original_filename}
        description="Automated findings are risk indicators. Verified status requires confirmation by the issuing company."
        actions={
          <>
            <a href={`/api/files/offer/${document.id}`} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Download aria-hidden="true" />Open file<span className="sr-only"> (opens a short-lived secure link in a new tab)</span>
            </a>
            {!processing && !final && !hasOpenRequest ? (
              <RequestVerificationForm documentId={document.id} companies={companies} suggestedCompanyId={document.company_id} />
            ) : null}
            <Link href={`/app/reports/new?document=${document.id}`} className={buttonVariants({ variant: document.verification_status === 'flagged' ? 'danger' : 'ghost', size: 'sm' })}>
              <ShieldAlert aria-hidden="true" />Report / investigate
            </Link>
          </>
        }
      />
      {processing ? <Alert tone="info" className="mb-6"><ProcessingPoller documentId={document.id} /></Alert> : null}
      {document.verification_status === 'flagged' ? (
        <Alert tone="warning" title="Flagged for suspicious inconsistencies" className="mb-6">
          This does not mean the offer is fraudulent. Review the findings, correct any extraction errors, request confirmation from the company, or open an investigation.
        </Alert>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <OfferSummary detail={detail} />
          <VerificationHistory detail={detail} />
        </div>
        <div className="space-y-6">
          <ExtractedDetails detail={detail} actions={!processing && !final ? (
            <div className="flex gap-2">
              <CorrectionForm documentId={document.id} current={currentValues} />
              {current ? <ImportCompensationButton documentId={document.id} /> : null}
            </div>
          ) : current ? <ImportCompensationButton documentId={document.id} /> : null} />
          <AnalysisCard detail={detail} />
        </div>
      </div>
    </>
  );
}
