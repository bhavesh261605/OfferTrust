import { ClipboardCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/actions';
import { ReferenceCheckForm } from '@/components/company/company-forms';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Alert, Card, CardHeader } from '@/components/ui/primitives';
import { formatDateTime, humanize } from '@/lib/format';
import { cancelVerificationRequest } from '@/server/actions/offers';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Reference checks' };

export default async function HrVerificationsPage() {
  const { supabase, userId } = await requirePageSession(['hr']);
  const [companies, memberships, requests] = await Promise.all([
    supabase.from('companies').select('id, name').eq('verification_status', 'verified').order('name').limit(500),
    supabase.from('company_members').select('id').eq('user_id', userId).eq('status', 'active'),
    supabase.from('verification_requests').select('*, companies(name), verification_evidence(confirmation_code, confirmed_fields, created_at)')
      .eq('requested_by', userId).eq('kind', 'reference_check').order('created_at', { ascending: false }).limit(100),
  ]);
  const checks = unwrap(requests);
  const hasMembership = unwrap(memberships).length > 0;

  return (
    <>
      <PageHeader title="Reference checks" description="Verify an offer a candidate presented to you by asking the issuing company to confirm its reference. You see the company's answer, not its internal records."
        actions={hasMembership ? <ReferenceCheckForm companies={unwrap(companies)} /> : null} />
      {!hasMembership ? <Alert tone="warning" className="mb-6">Join a verified company before requesting verifications. <Link href="/app/hr/company" className="font-medium underline">Company membership</Link></Alert> : null}
      <Card>
        <CardHeader title="Your requests" />
        {checks.length === 0 ? <EmptyState icon={ClipboardCheck} title="No reference checks yet" /> : (
          <DataTable caption="Your reference checks" headers={['Reference', 'Company', 'Candidate', 'Status', 'Outcome', '']}>
            {checks.map((check) => {
              const evidence = check.verification_evidence[0];
              return (
                <tr key={check.id}>
                  <Td className="font-mono text-xs">{check.offer_reference}</Td>
                  <Td>{check.companies?.name}</Td>
                  <Td>{check.candidate_name ?? check.candidate_email}</Td>
                  <Td><StatusBadge status={check.status} label={check.status === 'awaiting_company' ? 'Awaiting company' : undefined} /></Td>
                  <Td className="max-w-xs text-sm">
                    {evidence?.confirmation_code ? <span>Confirmed {evidence.confirmed_fields.map(humanize).join(', ')} · <Link href={`/verify/${evidence.confirmation_code}`} className="font-mono text-navy-700 underline">{evidence.confirmation_code}</Link></span> : null}
                    {check.response_notes ? <span className="block text-slate-700">{check.response_notes}</span> : null}
                    {check.responded_at ? <span className="block text-xs text-slate-500">{formatDateTime(check.responded_at)}</span> : null}
                  </Td>
                  <Td>{check.status === 'awaiting_company' ? <ActionButton action={cancelVerificationRequest.bind(null, check.id)} label="Cancel" successMessage="Request cancelled." /> : null}</Td>
                </tr>
              );
            })}
          </DataTable>
        )}
      </Card>
    </>
  );
}
