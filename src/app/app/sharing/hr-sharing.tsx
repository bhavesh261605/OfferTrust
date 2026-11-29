import { KeyRound, Send } from 'lucide-react';
import Link from 'next/link';
import { ActionButton } from '@/components/actions';
import { ConsentRequestForm, SharedDataViewer } from '@/components/consent/consent-forms';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader } from '@/components/ui/primitives';
import { fieldLabel, permissionState } from '@/lib/domain/consent';
import { formatDateTime } from '@/lib/format';
import { cancelConsentRequest } from '@/server/actions/consent';
import type { Session } from '@/server/auth';
import { unwrap } from '@/server/errors';

export async function HrSharing({ session }: { session: Session }) {
  const { supabase, userId } = session;
  const [memberships, requests, permissions] = await Promise.all([
    supabase.from('company_members').select('company_id, companies(id, name, verification_status)').eq('user_id', userId).eq('status', 'active'),
    supabase.from('consent_requests').select('*, companies(name), candidate:profiles!consent_requests_candidate_id_fkey(full_name, email)')
      .eq('hr_user_id', userId).order('created_at', { ascending: false }).limit(50),
    supabase.from('consent_permissions').select('*, candidate:profiles!consent_permissions_candidate_id_fkey(full_name)')
      .eq('hr_user_id', userId).order('granted_at', { ascending: false }).limit(50),
  ]);
  const companies = unwrap(memberships).flatMap((m) => (m.companies && m.companies.verification_status === 'verified' ? [{ id: m.companies.id, name: m.companies.name }] : []));
  const outgoing = unwrap(requests);
  const grants = unwrap(permissions);
  const now = new Date();

  return (
    <>
      <PageHeader title="Compensation access" description="Request consent from candidates and view only the fields they approve. Every view is authorised and logged."
        actions={<ConsentRequestForm companies={companies} />} />
      {companies.length === 0 ? (
        <Alert tone="warning" className="mb-6" title="Company membership required">
          You need an approved membership in a verified company before requesting access. <Link href="/app/hr/company" className="font-medium underline">Join a company</Link>.
        </Alert>
      ) : null}
      <div className="space-y-6">
        <Card>
          <CardHeader title="Permissions granted to you" description="Access is re-checked on every view: revoked or expired permissions are denied." />
          {grants.length === 0 ? <EmptyState icon={KeyRound} title="No permissions yet" /> : (
            <ul className="divide-y divide-slate-100">
              {grants.map((grant) => {
                const state = permissionState(grant, now);
                return (
                  <li key={grant.id} className="grid gap-4 px-5 py-4 md:grid-cols-[1fr_auto]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{grant.candidate?.full_name}</span><StatusBadge status={state} /></div>
                      <p className="mt-1 text-sm text-slate-700">Fields: {grant.granted_fields.map(fieldLabel).join(', ')}</p>
                      <p className="text-xs text-slate-600">Purpose: {grant.purpose} · {state === 'revoked' ? `Revoked ${formatDateTime(grant.revoked_at)}` : `Expires ${formatDateTime(grant.expires_at)}`}</p>
                    </div>
                    <div className="md:w-96"><SharedDataViewer permissionId={grant.id} /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Requests you sent" />
          {outgoing.length === 0 ? <CardBody><EmptyState icon={Send} title="No requests sent" /></CardBody> : (
            <DataTable caption="Compensation access requests you sent" headers={['Candidate', 'Fields', 'Status', 'Sent', '']}>
              {outgoing.map((request) => (
                <tr key={request.id}>
                  <Td><span className="font-medium">{request.candidate?.full_name}</span><span className="block text-xs text-slate-600">{request.companies?.name}</span></Td>
                  <Td>{request.requested_fields.map(fieldLabel).join(', ')}</Td>
                  <Td><StatusBadge status={request.status} /></Td>
                  <Td className="whitespace-nowrap">{formatDateTime(request.created_at)}</Td>
                  <Td>{request.status === 'pending' ? <ActionButton action={cancelConsentRequest.bind(null, request.id)} label="Cancel" successMessage="Request cancelled." /> : null}</Td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>
      </div>
    </>
  );
}
