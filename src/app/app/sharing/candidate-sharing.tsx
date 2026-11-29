import { History, Inbox, KeyRound } from 'lucide-react';
import { ActionButton } from '@/components/actions';
import { ConsentResponseForm } from '@/components/consent/consent-forms';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Card, CardHeader } from '@/components/ui/primitives';
import { daysRemaining, fieldLabel, permissionState } from '@/lib/domain/consent';
import { formatDateTime } from '@/lib/format';
import { revokeConsentPermission } from '@/server/actions/consent';
import type { Session } from '@/server/auth';
import { unwrap } from '@/server/errors';

export async function CandidateSharing({ session }: { session: Session }) {
  const { supabase, userId } = session;
  const [requests, permissions, logs, records] = await Promise.all([
    supabase.from('consent_requests').select('*, companies(name), hr:profiles!consent_requests_hr_user_id_fkey(full_name)')
      .eq('candidate_id', userId).eq('status', 'pending').order('created_at', { ascending: false }),
    supabase.from('consent_permissions').select('*, companies(name), hr:profiles!consent_permissions_hr_user_id_fkey(full_name), compensation_records(label)')
      .eq('candidate_id', userId).order('granted_at', { ascending: false }).limit(50),
    supabase.from('compensation_access_logs').select('*, accessor:profiles!compensation_access_logs_accessor_id_fkey(full_name)')
      .eq('candidate_id', userId).order('accessed_at', { ascending: false }).limit(50),
    supabase.from('compensation_records').select('id, label').eq('candidate_id', userId).order('created_at', { ascending: false }),
  ]);
  const pending = unwrap(requests);
  const grants = unwrap(permissions);
  const history = unwrap(logs);
  const recordOptions = unwrap(records);
  const now = new Date();

  return (
    <>
      <PageHeader title="Sharing & consent" description="Approve or decline HR requests field by field, set expiry, revoke access and review every access attempt." />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Incoming requests" description={`${pending.length} awaiting your decision`} />
          {pending.length === 0 ? <EmptyState icon={Inbox} title="No pending requests" /> : (
            <DataTable caption="Pending compensation access requests" headers={['From', 'Purpose', 'Fields requested', 'Received', '']}>
              {pending.map((request) => (
                <tr key={request.id}>
                  <Td><span className="font-medium">{request.hr?.full_name ?? 'HR professional'}</span><span className="block text-xs text-slate-600">{request.companies?.name}</span></Td>
                  <Td className="max-w-xs">{request.purpose}</Td>
                  <Td>{request.requested_fields.map(fieldLabel).join(', ')}</Td>
                  <Td className="whitespace-nowrap">{formatDateTime(request.created_at)}</Td>
                  <Td><ConsentResponseForm records={recordOptions} request={{
                    id: request.id, hrName: request.hr?.full_name ?? 'HR professional', companyName: request.companies?.name ?? '',
                    purpose: request.purpose, requestedFields: request.requested_fields, durationDays: request.requested_duration_days,
                  }} /></Td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>

        <Card>
          <CardHeader title="Permissions you granted" />
          {grants.length === 0 ? <EmptyState icon={KeyRound} title="You have not shared any compensation" /> : (
            <DataTable caption="Compensation sharing permissions" headers={['Shared with', 'Record', 'Fields', 'Status', 'Expires', '']}>
              {grants.map((grant) => {
                const state = permissionState(grant, now);
                return (
                  <tr key={grant.id}>
                    <Td><span className="font-medium">{grant.hr?.full_name}</span><span className="block text-xs text-slate-600">{grant.companies?.name}</span></Td>
                    <Td>{grant.compensation_records?.label}</Td>
                    <Td>{grant.granted_fields.map(fieldLabel).join(', ')}</Td>
                    <Td><StatusBadge status={state} label={state === 'active' ? `Active · ${daysRemaining(grant.expires_at, now)}d left` : undefined} /></Td>
                    <Td className="whitespace-nowrap">{formatDateTime(grant.revoked_at ?? grant.expires_at)}</Td>
                    <Td>{state === 'active' ? (
                      <ActionButton action={revokeConsentPermission.bind(null, grant.id, 'Revoked by candidate')} label="Revoke" variant="danger"
                        successMessage="Access revoked. Further requests will be denied."
                        confirm={{ title: 'Revoke access?', description: `${grant.hr?.full_name ?? 'This HR professional'} will immediately lose access to the shared fields.` }} />
                    ) : null}</Td>
                  </tr>
                );
              })}
            </DataTable>
          )}
        </Card>

        <Card>
          <CardHeader title="Access history" description="Every attempt to read your compensation, including denied attempts" />
          {history.length === 0 ? <EmptyState icon={History} title="No access yet" /> : (
            <DataTable caption="Compensation access history" headers={['When', 'Who', 'Outcome', 'Fields returned']}>
              {history.map((entry) => (
                <tr key={entry.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(entry.accessed_at)}</Td>
                  <Td>{entry.accessor?.full_name ?? 'Unknown'}</Td>
                  <Td><StatusBadge status={entry.outcome} /></Td>
                  <Td>{entry.fields_returned.length ? entry.fields_returned.map(fieldLabel).join(', ') : '—'}</Td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>
      </div>
    </>
  );
}
