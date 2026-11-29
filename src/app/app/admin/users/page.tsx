import { Search } from 'lucide-react';
import type { Metadata } from 'next';
import { ReasonActionDialog } from '@/components/actions';
import { StatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { DataTable, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card, Input, Select } from '@/components/ui/primitives';
import { ROLE_LABELS, ROLES, type AppRole } from '@/lib/auth/permissions';
import { formatDateTime } from '@/lib/format';
import { escapeLike, firstParam, PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { setAccountStatus } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Accounts' };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requirePageSession(['moderator']);
  const params = await searchParams;
  const page = parsePage(params.page);
  const q = firstParam(params.q)?.trim() ?? '';
  const role = firstParam(params.role) ?? '';
  const { from, to } = pageRange(page);
  let query = supabase.from('profiles').select('id, full_name, email, role, status, created_at', { count: 'exact' }).order('created_at', { ascending: false }).range(from, to);
  if (q) query = query.or(`full_name.ilike.%${escapeLike(q)}%,email.ilike.%${escapeLike(q)}%`);
  if ((ROLES as readonly string[]).includes(role)) query = query.eq('role', role as AppRole);
  const result = await query;

  return (
    <>
      <PageHeader title="Accounts" description="Suspend or reinstate accounts under the documented policy: repeated submission of altered documents, impersonation, or abuse of the reporting process. Every action requires a reason and is audited." />
      <Card>
        <form method="get" role="search" className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
          <label htmlFor="user-q" className="sr-only">Search accounts</label>
          <Input id="user-q" name="q" defaultValue={q} placeholder="Name or email" className="max-w-xs" />
          <label htmlFor="user-role" className="sr-only">Role</label>
          <Select id="user-role" name="role" defaultValue={role} className="max-w-[14rem]">
            <option value="">All roles</option>
            {ROLES.map((value) => <option key={value} value={value}>{ROLE_LABELS[value]}</option>)}
          </Select>
          <Button type="submit" variant="secondary"><Search aria-hidden="true" />Apply</Button>
        </form>
        <DataTable caption="User accounts" headers={['Account', 'Role', 'Status', 'Joined', '']}>
          {unwrap(result).map((user) => (
            <tr key={user.id}>
              <Td><span className="font-medium">{user.full_name}</span><span className="block text-xs text-slate-600">{user.email}</span></Td>
              <Td>{ROLE_LABELS[user.role]}</Td>
              <Td><StatusBadge status={user.status} /></Td>
              <Td className="whitespace-nowrap">{formatDateTime(user.created_at)}</Td>
              <Td>{user.role !== 'moderator' && user.id !== userId ? (
                user.status === 'active' ? (
                  <ReasonActionDialog action={setAccountStatus.bind(null, user.id, 'suspended')} triggerLabel="Suspend" title={`Suspend ${user.full_name}`} minLength={20} variant="danger" confirmLabel="Suspend account" successMessage="Account suspended." />
                ) : (
                  <ReasonActionDialog action={setAccountStatus.bind(null, user.id, 'active')} triggerLabel="Reinstate" title={`Reinstate ${user.full_name}`} minLength={20} variant="success" confirmLabel="Reinstate account" successMessage="Account reinstated." />
                )
              ) : null}</Td>
            </tr>
          ))}
        </DataTable>
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/admin/users" params={{ q, role }} />
      </Card>
    </>
  );
}
