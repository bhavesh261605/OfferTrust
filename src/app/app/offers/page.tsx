import { FileText, Search } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { OfferUploader } from '@/components/offers/offer-uploader';
import { RiskBadge, VerificationBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { DataTable, EmptyState, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card, CardBody, CardHeader, Input, Select } from '@/components/ui/primitives';
import { VERIFICATION_STATUSES, VERIFICATION_STATUS_INFO, type VerificationStatus } from '@/lib/domain/verification-state';
import { formatDateTime } from '@/lib/format';
import { escapeLike, firstParam, PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'My offers' };

export default async function OffersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requirePageSession(['candidate']);
  const params = await searchParams;
  const page = parsePage(params.page);
  const q = firstParam(params.q)?.trim() ?? '';
  const status = firstParam(params.status) ?? '';
  const { from, to } = pageRange(page);

  let query = supabase
    .from('offer_documents')
    .select('id, original_filename, verification_status, risk_level, risk_score, processing_status, created_at, duplicate_of', { count: 'exact' })
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (q) query = query.ilike('original_filename', `%${escapeLike(q)}%`);
  if ((VERIFICATION_STATUSES as readonly string[]).includes(status)) query = query.eq('verification_status', status as VerificationStatus);
  const result = await query;
  const documents = unwrap(result);

  return (
    <>
      <PageHeader title="My offers" description="Upload offer letters, follow automated analysis and request authoritative confirmation from the issuing company." />
      <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
        <Card className="h-fit">
          <CardHeader title="Upload an offer" />
          <CardBody><OfferUploader /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Uploaded offers" description={`${result.count ?? 0} document(s)`} />
          <form method="get" role="search" className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
            <label htmlFor="offers-q" className="sr-only">Search by file name</label>
            <Input id="offers-q" name="q" defaultValue={q} placeholder="Search by file name" className="max-w-xs" />
            <label htmlFor="offers-status" className="sr-only">Filter by status</label>
            <Select id="offers-status" name="status" defaultValue={status} className="max-w-[12rem]">
              <option value="">All statuses</option>
              {VERIFICATION_STATUSES.map((value) => <option key={value} value={value}>{VERIFICATION_STATUS_INFO[value].label}</option>)}
            </Select>
            <Button type="submit" variant="secondary"><Search aria-hidden="true" />Apply</Button>
          </form>
          {documents.length === 0 ? (
            <EmptyState icon={FileText} title="No offers yet" description="Upload your first offer letter to fingerprint and analyse it." />
          ) : (
            <DataTable caption="Your uploaded offer documents" headers={['Document', 'Verification', 'Automated risk', 'Uploaded']}>
              {documents.map((doc) => (
                <tr key={doc.id}>
                  <Td>
                    <Link href={`/app/offers/${doc.id}`} className="font-medium text-navy-800 hover:underline">{doc.original_filename}</Link>
                    {doc.duplicate_of ? <span className="ml-2 text-xs text-amber-800">Duplicate</span> : null}
                  </Td>
                  <Td><VerificationBadge status={doc.verification_status} /></Td>
                  <Td><RiskBadge level={doc.risk_level} score={doc.risk_score} /></Td>
                  <Td className="whitespace-nowrap text-slate-600">{formatDateTime(doc.created_at)}</Td>
                </tr>
              ))}
            </DataTable>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/offers" params={{ q, status }} />
        </Card>
      </div>
    </>
  );
}
