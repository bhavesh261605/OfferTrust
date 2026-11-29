import { Users } from 'lucide-react';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/actions';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Card, CardHeader } from '@/components/ui/primitives';
import { formatDateTime, humanize } from '@/lib/format';
import { decideMembership, removeMember } from '@/server/actions/company';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { getAdminCompany } from '@/server/queries/company';
import { NoCompany } from '../no-company';

export const metadata: Metadata = { title: 'HR members' };

export default async function MembersPage() {
  const session = await requirePageSession(['company_admin']);
  const company = await getAdminCompany(session);
  if (!company) return <><PageHeader title="HR members" /><NoCompany /></>;
  const members = unwrap(await session.supabase.from('company_members')
    .select('id, member_role, status, created_at, decided_at, profile:profiles!company_members_user_id_fkey(full_name, email)')
    .eq('company_id', company.id).order('created_at', { ascending: false }));

  return (
    <>
      <PageHeader title="HR members" description="Approve HR professionals who may act for your company. Removing a member immediately ends their compensation access obtained on your behalf." />
      <Card>
        <CardHeader title={company.name} description={`${members.filter((m) => m.status === 'active').length} active member(s)`} />
        {members.length === 0 ? <EmptyState icon={Users} title="No members yet" description="HR professionals can request to join from their account." /> : (
          <DataTable caption="Company members" headers={['Member', 'Role', 'Status', 'Requested', 'Actions']}>
            {members.map((member) => (
              <tr key={member.id}>
                <Td><span className="font-medium">{member.profile?.full_name}</span><span className="block text-xs text-slate-600">{member.profile?.email}</span></Td>
                <Td>{humanize(member.member_role)}</Td>
                <Td><StatusBadge status={member.status} /></Td>
                <Td className="whitespace-nowrap">{formatDateTime(member.created_at)}</Td>
                <Td>
                  <div className="flex gap-2">
                    {member.status === 'pending' ? (
                      <>
                        <ActionButton action={decideMembership.bind(null, member.id, true)} label="Approve" variant="success" successMessage="Member approved." />
                        <ActionButton action={decideMembership.bind(null, member.id, false)} label="Decline" variant="danger" successMessage="Request declined."
                          confirm={{ title: 'Decline this request?', description: 'The HR professional will be notified.' }} />
                      </>
                    ) : null}
                    {member.status === 'active' && member.member_role === 'hr' ? (
                      <ActionButton action={removeMember.bind(null, member.id)} label="Remove" variant="danger" successMessage="Member removed."
                        confirm={{ title: 'Remove this member?', description: 'They lose company capabilities immediately, including compensation access granted for your company.' }} />
                    ) : null}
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
