import { Search, ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CaseStatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { DataTable, EmptyState, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card, Input, Select } from '@/components/ui/primitives';
import { FRAUD_CASE_STATUSES, FRAUD_CATEGORY_LABELS, FRAUD_STATUS_INFO, type FraudCaseStatus } from '@/lib/domain/fraud-workflow';
import { formatDateTime } from '@/lib/format';
import { escapeLike, firstParam, PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Investigations' };

export default async function CasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase } = await requirePageSession(['moderator']);
  const params = await searchParams;
  const page = parsePage(params.page);
  const q = firstParam(params.q)?.trim() ?? '';
  const status = firstParam(params.status) ?? 'open';
  const { from, to } = pageRange(page);
  let query = supabase.from('fraud_reports')
    .select('id, case_number, title, category, status, created_at, updated_at, assignee:profiles!fraud_reports_assigned_moderator_id_fkey(full_name)', { count: 'exact' })
    .order('created_at', { ascending: false }).range(from, to);
  if (status === 'open') query = query.in('status', ['submitted', 'under_review', 'additional_evidence_required', 'appealed']);
  else if ((FRAUD_CASE_STATUSES as readonly string[]).includes(status)) query = query.eq('status', status as FraudCaseStatus);
  if (q) query = query.or(`case_number.ilike.%${escapeLike(q)}%,title.ilike.%${escapeLike(q)}%`);
  const result = await query;
  const cases = unwrap(result);

  return (
    <>
      <PageHeader title="Investigations" description="Review evidence, request more information, give parties an opportunity to respond, and record reasoned decisions." />
      <Card>
        <form method="get" role="search" className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
          <label htmlFor="case-q" className="sr-only">Search cases</label>
          <Input id="case-q" name="q" defaultValue={q} placeholder="Case number or title" className="max-w-xs" />
          <label htmlFor="case-status" className="sr-only">Status</label>
          <Select id="case-status" name="status" defaultValue={status} className="max-w-[14rem]">
            <option value="open">Open cases</option>
            <option value="all">All cases</option>
            {FRAUD_CASE_STATUSES.map((value) => <option key={value} value={value}>{FRAUD_STATUS_INFO[value].label}</option>)}
          </Select>
          <Button type="submit" variant="secondary"><Search aria-hidden="true" />Apply</Button>
        </form>
        {cases.length === 0 ? <EmptyState icon={ShieldAlert} title="No cases match" /> : (
          <DataTable caption="Fraud cases" headers={['Case', 'Category', 'Status', 'Assigned to', 'Submitted']}>
            {cases.map((item) => (
              <tr key={item.id}>
                <Td><Link href={`/app/admin/cases/${item.id}`} className="font-medium text-navy-800 hover:underline">{item.case_number}</Link><span className="block text-xs text-slate-600">{item.title}</span></Td>
                <Td>{FRAUD_CATEGORY_LABELS[item.category]}</Td>
                <Td><CaseStatusBadge status={item.status} /></Td>
                <Td>{item.assignee?.full_name ?? <span className="text-slate-500">Unassigned</span>}</Td>
                <Td className="whitespace-nowrap">{formatDateTime(item.created_at)}</Td>
              </tr>
            ))}
          </DataTable>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/admin/cases" params={{ q, status }} />
      </Card>
    </>
  );
}
