import { ShieldAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CaseStatusBadge } from '@/components/status';
import { buttonVariants } from '@/components/ui/button';
import { DataTable, EmptyState, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS } from '@/lib/domain/fraud-workflow';
import { formatDateTime } from '@/lib/format';
import { PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Fraud reports' };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requirePageSession(['candidate', 'hr', 'company_admin', 'moderator']);
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page);
  const result = await supabase.from('fraud_reports').select('id, case_number, title, category, status, created_at, updated_at', { count: 'exact' })
    .eq('reporter_id', userId).order('created_at', { ascending: false }).range(from, to);
  const reports = unwrap(result);

  return (
    <>
      <PageHeader title="Fraud reports" description="Report fake offers, recruiters or impersonation with evidence, and follow the investigation."
        actions={<Link href="/app/reports/new" className={buttonVariants({ size: 'sm' })}>New report</Link>} />
      <Card>
        {reports.length === 0 ? (
          <EmptyState icon={ShieldAlert} title="You have not filed any reports" description="If something about an offer or recruiter seems wrong, report it with whatever evidence you have." />
        ) : (
          <DataTable caption="Your fraud reports" headers={['Case', 'Category', 'Status', 'Submitted', 'Updated']}>
            {reports.map((report) => (
              <tr key={report.id}>
                <Td><Link href={`/app/reports/${report.id}`} className="font-medium text-navy-800 hover:underline">{report.case_number}</Link><span className="block text-xs text-slate-600">{report.title}</span></Td>
                <Td>{FRAUD_CATEGORY_LABELS[report.category]}</Td>
                <Td><CaseStatusBadge status={report.status} /></Td>
                <Td className="whitespace-nowrap">{formatDateTime(report.created_at)}</Td>
                <Td className="whitespace-nowrap">{formatDateTime(report.updated_at)}</Td>
              </tr>
            ))}
          </DataTable>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/reports" />
      </Card>
    </>
  );
}
