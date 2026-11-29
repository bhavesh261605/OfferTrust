import { FileCheck2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card, CardHeader } from '@/components/ui/primitives';
import { formatDateTime, humanize } from '@/lib/format';
import { PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { getAdminCompany } from '@/server/queries/company';
import { NoCompany } from '../no-company';

export const metadata: Metadata = { title: 'Offer confirmations' };

export default async function ConfirmationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePageSession(['company_admin']);
  const company = await getAdminCompany(session);
  if (!company) return <><PageHeader title="Offer confirmations" /><NoCompany /></>;
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page);
  const result = await session.supabase.from('verification_requests')
    .select('id, kind, status, offer_reference, candidate_name, job_title, created_at, responded_at, requester:profiles!verification_requests_requested_by_fkey(full_name)', { count: 'exact' })
    .eq('company_id', company.id).order('status').order('created_at', { ascending: false }).range(from, to);
  const requests = unwrap(result);

  return (
    <>
      <PageHeader title="Offer confirmations" description="Candidates and HR professionals ask you to confirm offers. Your confirmation is the authoritative evidence that marks an offer Verified." />
      <Card>
        <CardHeader title="Requests" description={`${requests.filter((r) => r.status === 'awaiting_company').length} awaiting response`} />
        {requests.length === 0 ? <EmptyState icon={FileCheck2} title="No confirmation requests yet" /> : (
          <DataTable caption="Confirmation requests" headers={['Request', 'Type', 'Claimed candidate / role', 'Status', 'Received']}>
            {requests.map((request) => (
              <tr key={request.id}>
                <Td><Link href={`/app/company/confirmations/${request.id}`} className="font-medium text-navy-800 hover:underline">{request.offer_reference ?? 'No reference'}</Link>
                  <span className="block text-xs text-slate-600">From {request.requester?.full_name}</span></Td>
                <Td>{humanize(request.kind)}</Td>
                <Td>{request.candidate_name ?? '—'}<span className="block text-xs text-slate-600">{request.job_title ?? ''}</span></Td>
                <Td><StatusBadge status={request.status} label={request.status === 'awaiting_company' ? 'Awaiting response' : undefined} /></Td>
                <Td className="whitespace-nowrap">{formatDateTime(request.created_at)}</Td>
              </tr>
            ))}
          </DataTable>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/company/confirmations" />
      </Card>
    </>
  );
}
