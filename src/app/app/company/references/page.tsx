import { ListChecks, Search } from 'lucide-react';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/actions';
import { OfferReferenceForm } from '@/components/company/company-forms';
import { StatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { DataTable, EmptyState, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Alert, Card, Input } from '@/components/ui/primitives';
import { formatDate, formatMoney } from '@/lib/format';
import { escapeLike, firstParam, PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { revokeOfferReference } from '@/server/actions/company';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { getAdminCompany } from '@/server/queries/company';
import { NoCompany } from '../no-company';

export const metadata: Metadata = { title: 'Offer references' };

export default async function ReferencesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePageSession(['company_admin']);
  const company = await getAdminCompany(session);
  if (!company) return <><PageHeader title="Offer references" /><NoCompany /></>;
  const params = await searchParams;
  const page = parsePage(params.page);
  const q = firstParam(params.q)?.trim() ?? '';
  const { from, to } = pageRange(page);
  let query = session.supabase.from('offer_references').select('*', { count: 'exact' }).eq('company_id', company.id).order('created_at', { ascending: false }).range(from, to);
  if (q) query = query.or(`reference_code.ilike.%${escapeLike(q)}%,candidate_name.ilike.%${escapeLike(q)}%`);
  const result = await query;
  const refs = unwrap(result);
  const verified = company.verification_status === 'verified';

  return (
    <>
      <PageHeader title="Offer references" description="Unique references printed on your offer letters let OfferTrust recognise genuine offers and flag unknown references."
        actions={verified ? <OfferReferenceForm companyId={company.id} /> : null} />
      {!verified ? <Alert tone="warning" className="mb-6">References can be issued once your company is verified.</Alert> : null}
      <Card>
        <form method="get" role="search" className="flex gap-2 border-b border-slate-100 px-5 py-3">
          <label htmlFor="ref-q" className="sr-only">Search references</label>
          <Input id="ref-q" name="q" defaultValue={q} placeholder="Reference or candidate" className="max-w-xs" />
          <Button type="submit" variant="secondary"><Search aria-hidden="true" />Search</Button>
        </form>
        {refs.length === 0 ? <EmptyState icon={ListChecks} title="No references issued" /> : (
          <DataTable caption="Issued offer references" headers={['Reference', 'Candidate', 'Position', 'Issued', 'CTC', 'Status', '']}>
            {refs.map((ref) => (
              <tr key={ref.id}>
                <Td className="font-mono text-xs">{ref.reference_code}</Td>
                <Td><span className="font-medium">{ref.candidate_name}</span><span className="block text-xs text-slate-600">{ref.candidate_email}</span></Td>
                <Td>{ref.job_title}</Td>
                <Td className="whitespace-nowrap">{formatDate(ref.issue_date)}</Td>
                <Td>{formatMoney(ref.annual_ctc, ref.currency)}</Td>
                <Td><StatusBadge status={ref.status} /></Td>
                <Td>{ref.status !== 'revoked' ? <ActionButton action={revokeOfferReference.bind(null, ref.id)} label="Revoke" variant="danger" successMessage="Reference revoked."
                  confirm={{ title: 'Revoke this reference?', description: 'Documents quoting it will be flagged as using a revoked reference.' }} /> : null}</Td>
              </tr>
            ))}
          </DataTable>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/company/references" params={{ q }} />
      </Card>
    </>
  );
}
