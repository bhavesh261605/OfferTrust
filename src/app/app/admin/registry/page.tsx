import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ReasonActionDialog } from '@/components/actions';
import { CorrectRegistryForm } from '@/components/fraud/fraud-forms';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Card } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS } from '@/lib/domain/fraud-workflow';
import { formatDate } from '@/lib/format';
import { withdrawRegistryEntry } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Registry management' };

export default async function RegistryAdminPage() {
  const { supabase } = await requirePageSession(['moderator']);
  const entries = unwrap(await supabase.from('fraud_registry').select('*').order('published_at', { ascending: false }).limit(200));
  return (
    <>
      <PageHeader title="Registry management" description="Correct or withdraw published findings. All changes are recorded in the case history and audit log." />
      <Card>
        {entries.length === 0 ? <EmptyState icon={ShieldCheck} title="No registry entries" /> : (
          <DataTable caption="Registry entries" headers={['Case', 'Entity', 'Category', 'Status', 'Appeal', 'Published', 'Actions']}>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <Td><Link href={`/app/admin/cases/${entry.report_id}`} className="font-medium text-navy-800 hover:underline">{entry.case_number}</Link></Td>
                <Td className="max-w-xs">{entry.public_entity_reference}</Td>
                <Td>{FRAUD_CATEGORY_LABELS[entry.category]}</Td>
                <Td><StatusBadge status={entry.status} /></Td>
                <Td><StatusBadge status={entry.appeal_status} /></Td>
                <Td className="whitespace-nowrap">{formatDate(entry.published_at)}</Td>
                <Td>{entry.status !== 'withdrawn' ? (
                  <div className="flex gap-2">
                    <CorrectRegistryForm registryId={entry.id} reference={entry.public_entity_reference} summary={entry.finding_summary} />
                    <ReasonActionDialog action={withdrawRegistryEntry.bind(null, entry.id)} triggerLabel="Withdraw" title="Withdraw registry entry" minLength={20} variant="danger" confirmLabel="Withdraw" successMessage="Entry withdrawn." />
                  </div>
                ) : null}</Td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </>
  );
}
