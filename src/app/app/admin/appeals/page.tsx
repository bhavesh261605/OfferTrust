import { Gavel } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Card } from '@/components/ui/primitives';
import { formatDateTime, humanize } from '@/lib/format';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Appeals' };

export default async function AppealsPage() {
  const { supabase } = await requirePageSession(['moderator']);
  const appeals = unwrap(await supabase.from('fraud_appeals')
    .select('*, fraud_reports(case_number, title), appellant:profiles!fraud_appeals_appellant_id_fkey(full_name, role)')
    .order('status').order('created_at', { ascending: false }).limit(200));
  return (
    <>
      <PageHeader title="Appeals" description="Appeals are decided in the case workspace by a moderator who did not make the original decision." />
      <Card>
        {appeals.length === 0 ? <EmptyState icon={Gavel} title="No appeals" /> : (
          <DataTable caption="Appeals" headers={['Case', 'Appellant', 'Original decision', 'Status', 'Submitted']}>
            {appeals.map((appeal) => (
              <tr key={appeal.id}>
                <Td><Link href={`/app/admin/cases/${appeal.report_id}`} className="font-medium text-navy-800 hover:underline">{appeal.fraud_reports?.case_number}</Link><span className="block text-xs text-slate-600">{appeal.fraud_reports?.title}</span></Td>
                <Td>{appeal.appellant?.full_name}<span className="block text-xs text-slate-600">{appeal.appellant ? humanize(appeal.appellant.role) : ''}</span></Td>
                <Td>{humanize(appeal.original_status)}</Td>
                <Td><StatusBadge status={appeal.status} /></Td>
                <Td className="whitespace-nowrap">{formatDateTime(appeal.created_at)}</Td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </>
  );
}
