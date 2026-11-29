import { CheckCircle2, XCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ConfirmationResponseForm } from '@/components/company/company-forms';
import { StatusBadge } from '@/components/status';
import { PageHeader } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader, DetailList } from '@/components/ui/primitives';
import { formatDate, formatDateTime, formatMoney, humanize } from '@/lib/format';
import { uuidSchema } from '@/lib/validation/schemas';
import { requirePageSession } from '@/server/auth';
import { fromDatabaseError } from '@/server/errors';

export const metadata: Metadata = { title: 'Confirmation request' };

const str = z.string().nullable().optional();
const claimsSchema = z.object({
  request: z.object({ id: z.string(), kind: z.string(), status: z.string(), createdAt: z.string(), message: str, shareCompensation: z.boolean(), responseNotes: str }),
  requester: z.object({ name: z.string(), role: z.string() }),
  claims: z.object({
    candidateName: str, candidateEmail: str, companyName: str, jobTitle: str, department: str, issueDate: str, joiningDate: str,
    offerReference: str, signatory: str, issuerEmail: str, documentSha256: str, requesterCompanies: z.array(z.string()).optional(),
    compensation: z.object({ currency: str, annualCtc: z.number().nullable(), fixedCompensation: z.number().nullable(), variableCompensation: z.number().nullable(), bonus: z.number().nullable() }).nullable().optional(),
  }),
  referenceMatch: z.object({
    found: z.boolean(), status: str, candidateNameMatches: z.boolean().nullable().optional(), candidateEmailMatches: z.boolean().nullable().optional(),
    jobTitleMatches: z.boolean().nullable().optional(), issueDateMatches: z.boolean().nullable().optional(), ctcMatches: z.boolean().nullable().optional(),
  }).nullable(),
});

function Match({ ok, label }: { ok: boolean | null | undefined; label: string }) {
  if (ok == null) return <li className="text-sm text-slate-500">{label}: not compared</li>;
  return (
    <li className={`flex items-center gap-2 text-sm ${ok ? 'text-emerald-800' : 'text-red-700'}`}>
      {ok ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <XCircle className="size-4" aria-hidden="true" />}{label}: {ok ? 'matches your record' : 'differs from your record'}
    </li>
  );
}

export default async function ConfirmationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const { supabase } = await requirePageSession(['company_admin']);
  const { data, error } = await supabase.rpc('get_verification_claims', { p_request_id: id });
  if (error) {
    if (fromDatabaseError(error).code === 'not_found') notFound();
    throw fromDatabaseError(error);
  }
  const { request, requester, claims, referenceMatch } = claimsSchema.parse(data);
  const awaiting = request.status === 'awaiting_company';

  return (
    <>
      <p className="mb-3 text-sm"><Link href="/app/company/confirmations" className="font-medium text-navy-700 hover:underline">← All requests</Link></p>
      <PageHeader eyebrow={humanize(request.kind)} title={claims.offerReference ?? 'Offer without a reference'} actions={<StatusBadge status={request.status} />}
        description={`Requested by ${requester.name} (${humanize(requester.role)}) on ${formatDateTime(request.createdAt)}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="What is claimed" description="Compare these details with your HR records before responding." />
            <CardBody className="space-y-5">
              <DetailList items={[
                { label: 'Candidate', value: claims.candidateName ?? '—' },
                { label: 'Candidate email', value: claims.candidateEmail ?? '—' },
                { label: 'Position', value: claims.jobTitle ?? '—' },
                { label: 'Department', value: claims.department ?? '—' },
                { label: 'Issue date', value: formatDate(claims.issueDate) },
                { label: 'Joining date', value: formatDate(claims.joiningDate) },
                { label: 'Signatory', value: claims.signatory ?? '—' },
                { label: 'Sender', value: claims.issuerEmail ?? '—' },
                ...(claims.requesterCompanies ? [{ label: 'Requester companies', value: claims.requesterCompanies.join(', ') || '—' }] : []),
              ]} />
              {claims.compensation ? (
                <div className="rounded-md border border-slate-200 p-4">
                  <p className="mb-3 text-xs font-medium uppercase tracking-wide text-slate-500">Compensation shared by the candidate for confirmation</p>
                  <DetailList columns={2} items={[
                    { label: 'Annual CTC', value: formatMoney(claims.compensation.annualCtc, claims.compensation.currency) },
                    { label: 'Fixed', value: formatMoney(claims.compensation.fixedCompensation, claims.compensation.currency) },
                    { label: 'Variable', value: formatMoney(claims.compensation.variableCompensation, claims.compensation.currency) },
                    { label: 'Bonus', value: formatMoney(claims.compensation.bonus, claims.compensation.currency) },
                  ]} />
                </div>
              ) : request.kind === 'document_confirmation' ? <Alert tone="info">The candidate did not share compensation for this confirmation.</Alert> : null}
              {claims.documentSha256 ? <p className="break-all text-xs text-slate-500">Document SHA-256: <span className="font-mono">{claims.documentSha256}</span></p> : null}
              {request.message ? <p className="text-sm text-slate-700">Message: “{request.message}”</p> : null}
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Your reference records" />
            <CardBody>
              {referenceMatch?.found ? (
                <ul className="space-y-1.5">
                  <li className="text-sm text-slate-700">Reference found · status {humanize(referenceMatch.status ?? '')}</li>
                  <Match ok={referenceMatch.candidateNameMatches} label="Candidate name" />
                  <Match ok={referenceMatch.candidateEmailMatches} label="Candidate email" />
                  <Match ok={referenceMatch.jobTitleMatches} label="Position" />
                  <Match ok={referenceMatch.issueDateMatches} label="Issue date" />
                  <Match ok={referenceMatch.ctcMatches} label="Annual CTC" />
                </ul>
              ) : <Alert tone="warning">No reference with this code was issued by your company.</Alert>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Respond" />
            <CardBody>
              {awaiting ? <ConfirmationResponseForm requestId={request.id} compensationShared={request.shareCompensation} /> : (
                <Alert tone="info" title="Already answered">{request.responseNotes ?? 'Your response has been recorded.'}</Alert>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
