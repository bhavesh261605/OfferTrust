import { Lock, Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/actions';
import { CompensationRecordForm } from '@/components/consent/consent-forms';
import { VerificationBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Alert, Card, CardHeader } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/format';
import { deleteCompensationRecord } from '@/server/actions/consent';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Compensation records' };

const str = (value: number | string | null) => (value == null ? '' : String(value));

export default async function CompensationPage() {
  const { supabase, userId } = await requirePageSession(['candidate']);
  const [records, documents] = await Promise.all([
    supabase.from('compensation_records').select('*, offer_documents(id, original_filename, verification_status)').eq('candidate_id', userId).order('created_at', { ascending: false }),
    supabase.from('offer_documents').select('id, original_filename').eq('owner_id', userId).order('created_at', { ascending: false }).limit(100),
  ]);
  const rows = unwrap(records);
  const docs = unwrap(documents);

  return (
    <>
      <PageHeader title="Compensation records" description="Your compensation details. They are never visible to anyone unless you approve a request for specific fields."
        actions={<CompensationRecordForm documents={docs} />} />
      <Alert tone="info" className="mb-6" title="Private by default">
        <span className="flex items-start gap-2"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />HR professionals can only see fields you approve, for the duration you choose. Manage access on <Link href="/app/sharing" className="font-medium underline">Sharing &amp; consent</Link>.</span>
      </Alert>
      <Card>
        <CardHeader title="Records" description={`${rows.length} record(s)`} />
        {rows.length === 0 ? (
          <EmptyState icon={Wallet} title="No compensation records" description="Add one manually or import it from an analysed offer." />
        ) : (
          <DataTable caption="Your compensation records" headers={['Record', 'Total CTC', 'Fixed', 'Variable', 'Linked offer', 'Actions']}>
            {rows.map((record) => (
              <tr key={record.id}>
                <Td><span className="font-medium text-slate-900">{record.label}</span><span className="block text-xs text-slate-600">{record.job_title} · {record.company_name}{record.location ? ` · ${record.location}` : ''}</span></Td>
                <Td>{formatMoney(record.total_ctc, record.currency)}</Td>
                <Td>{formatMoney(record.fixed_compensation, record.currency)}</Td>
                <Td>{formatMoney(record.variable_compensation, record.currency)}</Td>
                <Td>{record.offer_documents ? (
                  <span className="flex flex-col gap-1"><Link href={`/app/offers/${record.offer_documents.id}`} className="text-navy-700 hover:underline">{record.offer_documents.original_filename}</Link><VerificationBadge status={record.offer_documents.verification_status} /></span>
                ) : <span className="text-slate-500">Not linked</span>}</Td>
                <Td>
                  <div className="flex gap-2">
                    <CompensationRecordForm documents={docs} record={{
                      id: record.id, label: record.label, companyName: record.company_name, jobTitle: record.job_title, location: record.location ?? '',
                      currency: record.currency, totalCtc: str(record.total_ctc), fixedCompensation: str(record.fixed_compensation),
                      variableCompensation: str(record.variable_compensation), joiningBonus: str(record.joining_bonus), annualBonus: str(record.annual_bonus),
                      documentId: record.document_id ?? '',
                    }} />
                    <ActionButton action={deleteCompensationRecord.bind(null, record.id)} label="Delete" variant="danger" successMessage="Record deleted."
                      confirm={{ title: 'Delete this record?', description: 'Any permissions that share this record will stop working immediately.' }} />
                  </div>
                </Td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
    </>
  );
}
