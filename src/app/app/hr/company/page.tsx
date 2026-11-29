import { Building2, Search } from 'lucide-react';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/actions';
import { CompanyStatusBadge, StatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Card, CardHeader, Input } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/format';
import { escapeLike, firstParam } from '@/lib/utils';
import { requestCompanyMembership } from '@/server/actions/company';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Company membership' };

export default async function HrCompanyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requirePageSession(['hr']);
  const q = firstParam((await searchParams).q)?.trim() ?? '';
  let companiesQuery = supabase.from('companies').select('id, name, email_domain, industry, headquarters').eq('verification_status', 'verified').order('name').limit(25);
  if (q) companiesQuery = companiesQuery.ilike('name', `%${escapeLike(q)}%`);
  const [memberships, companies] = await Promise.all([
    supabase.from('company_members').select('id, status, created_at, decided_at, companies(id, name, verification_status)').eq('user_id', userId).order('created_at', { ascending: false }),
    companiesQuery,
  ]);
  const mine = unwrap(memberships);
  const memberOf = new Set(mine.filter((m) => ['active', 'pending'].includes(m.status)).map((m) => m.companies?.id));

  return (
    <>
      <PageHeader title="Company membership" description="Join a verified company to run reference checks and request compensation access on its behalf. A company administrator approves each request." />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Your memberships" />
          {mine.length === 0 ? <EmptyState icon={Building2} title="You are not a member of any company yet" /> : (
            <DataTable caption="Your company memberships" headers={['Company', 'Company status', 'Membership', 'Requested']}>
              {mine.map((m) => (
                <tr key={m.id}>
                  <Td className="font-medium">{m.companies?.name}</Td>
                  <Td>{m.companies ? <CompanyStatusBadge status={m.companies.verification_status} /> : null}</Td>
                  <Td><StatusBadge status={m.status} /></Td>
                  <Td className="whitespace-nowrap">{formatDateTime(m.created_at)}</Td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>
        <Card>
          <CardHeader title="Verified companies" />
          <form method="get" role="search" className="flex gap-2 border-b border-slate-100 px-5 py-3">
            <label htmlFor="company-q" className="sr-only">Search companies</label>
            <Input id="company-q" name="q" defaultValue={q} placeholder="Search by name" className="max-w-xs" />
            <Button type="submit" variant="secondary"><Search aria-hidden="true" />Search</Button>
          </form>
          <DataTable caption="Verified companies you can join" headers={['Company', 'Domain', 'Location', '']}>
            {unwrap(companies).map((company) => (
              <tr key={company.id}>
                <Td className="font-medium">{company.name}<span className="block text-xs text-slate-600">{company.industry ?? ''}</span></Td>
                <Td>{company.email_domain}</Td>
                <Td>{company.headquarters ?? '—'}</Td>
                <Td>{memberOf.has(company.id) ? <span className="text-sm text-slate-500">Requested</span> : (
                  <ActionButton action={requestCompanyMembership.bind(null, company.id)} label="Request to join" successMessage="Membership requested. A company administrator will review it." />
                )}</Td>
              </tr>
            ))}
          </DataTable>
        </Card>
      </div>
    </>
  );
}
