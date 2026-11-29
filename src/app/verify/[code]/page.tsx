import { ShieldCheck, ShieldX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { FileHashCheck } from '@/components/forms/file-hash-check';
import { PublicPage } from '@/components/site-chrome';
import { VerificationBadge } from '@/components/status';
import { PageHeader } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader, DetailList } from '@/components/ui/primitives';
import { formatDateTime, humanize } from '@/lib/format';
import { unwrap } from '@/server/errors';
import { createUserClient } from '@/server/supabase/clients';
import { backendConfigured } from '@/server/env';
import { ServiceUnavailable } from '@/components/service-unavailable';

export const metadata: Metadata = { title: 'Confirmation record' };

const recordSchema = z.discriminatedUnion('found', [
  z.object({ found: z.literal(false) }),
  z.object({
    found: z.literal(true),
    confirmationCode: z.string(),
    companyName: z.string(),
    companyDomain: z.string(),
    companyVerified: z.boolean(),
    confirmedFields: z.array(z.string()),
    confirmedAt: z.string(),
    documentSha256: z.string().nullable(),
    requestKind: z.enum(['document_confirmation', 'reference_check']).nullable(),
    currentDocumentStatus: z.enum(['pending', 'processing', 'verified', 'flagged', 'rejected']).nullable(),
  }),
]);

export default async function ConfirmationRecordPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!backendConfigured()) return <ServiceUnavailable />;
  const supabase = await createUserClient();
  const record = /^OTC-[A-Za-z0-9]{16}$/.test(code)
    ? recordSchema.parse(unwrap(await supabase.rpc('lookup_confirmation', { p_code: code })))
    : ({ found: false } as const);

  return (
    <PublicPage>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <p className="mb-4 text-sm"><Link href="/verify" className="font-medium text-navy-700 hover:underline">← Check another code</Link></p>
        {!record.found ? (
          <Alert tone="warning" title="No confirmation record found">
            Check the code and try again. OfferTrust only issues confirmation codes when a verified company confirms an offer.
          </Alert>
        ) : (
          <>
            <PageHeader eyebrow={record.confirmationCode} title={`Confirmed by ${record.companyName}`}
              actions={record.currentDocumentStatus ? <VerificationBadge status={record.currentDocumentStatus} /> : null} />
            {record.currentDocumentStatus === 'rejected' ? (
              <Alert tone="danger" title="Document later rejected" className="mb-6">A subsequent authorised review rejected this document. Do not rely on this confirmation.</Alert>
            ) : null}
            <Card>
              <CardHeader title={<span className="flex items-center gap-2">{record.companyVerified ? <ShieldCheck className="size-5 text-emerald-700" aria-hidden="true" /> : <ShieldX className="size-5 text-red-700" aria-hidden="true" />}Company confirmation</span>}
                description="This record contains no personal or compensation information." />
              <CardBody className="space-y-6">
                <DetailList items={[
                  { label: 'Company', value: record.companyName },
                  { label: 'Verified domain', value: record.companyDomain },
                  { label: 'Company status', value: record.companyVerified ? 'Verified company' : 'No longer verified' },
                  { label: 'Confirmed at', value: formatDateTime(record.confirmedAt) },
                  { label: 'Confirmation type', value: record.requestKind ? humanize(record.requestKind) : '—' },
                  { label: 'Confirmed details', value: record.confirmedFields.map(humanize).join(', ') },
                ]} />
                {record.documentSha256 ? (
                  <div className="space-y-4 border-t border-slate-100 pt-4">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Document fingerprint (SHA-256)</p>
                      <p className="mt-1 break-all font-mono text-xs text-slate-800">{record.documentSha256}</p>
                    </div>
                    <FileHashCheck expected={record.documentSha256} />
                  </div>
                ) : null}
              </CardBody>
            </Card>
          </>
        )}
      </div>
    </PublicPage>
  );
}
