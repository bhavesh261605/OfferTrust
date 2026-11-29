import { Search } from 'lucide-react';
import type { Metadata } from 'next';
import { Button } from '@/components/ui/button';
import { DataTable, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card, Input, Select } from '@/components/ui/primitives';
import { formatDateTime, humanize } from '@/lib/format';
import { escapeLike, firstParam, pageRange, parsePage } from '@/lib/utils';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Audit log' };

const RESOURCE_TYPES = ['profile', 'company', 'company_member', 'offer_document', 'verification_request', 'consent_request', 'consent_permission', 'offer_reference', 'fraud_report', 'fraud_registry', 'fraud_appeal'];
const AUDIT_PAGE_SIZE = 50;

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase } = await requirePageSession(['moderator']);
  const params = await searchParams;
  const page = parsePage(params.page);
  const action = firstParam(params.action)?.trim() ?? '';
  const resource = firstParam(params.resource) ?? '';
  const { from, to } = pageRange(page, AUDIT_PAGE_SIZE);
  let query = supabase.from('audit_logs').select('*, actor:profiles!audit_logs_actor_id_fkey(full_name)', { count: 'exact' }).order('created_at', { ascending: false }).range(from, to);
  if (action) query = query.ilike('action', `${escapeLike(action)}%`);
  if (RESOURCE_TYPES.includes(resource)) query = query.eq('resource_type', resource);
  const result = await query;

  return (
    <>
      <PageHeader title="Audit log" description="Append-only record of security-relevant actions. Records cannot be modified or deleted by any role. Metadata excludes documents, passwords and compensation values." />
      <Card>
        <form method="get" role="search" className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
          <label htmlFor="audit-action" className="sr-only">Action prefix</label>
          <Input id="audit-action" name="action" defaultValue={action} placeholder="Action, e.g. consent." className="max-w-xs" />
          <label htmlFor="audit-resource" className="sr-only">Resource type</label>
          <Select id="audit-resource" name="resource" defaultValue={resource} className="max-w-[14rem]">
            <option value="">All resources</option>
            {RESOURCE_TYPES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
          </Select>
          <Button type="submit" variant="secondary"><Search aria-hidden="true" />Filter</Button>
        </form>
        <DataTable caption="Audit events" headers={['Time', 'Actor', 'Action', 'Resource', 'Metadata']}>
          {unwrap(result).map((event) => (
            <tr key={event.id}>
              <Td className="whitespace-nowrap text-xs">{formatDateTime(event.created_at)}</Td>
              <Td>{event.actor?.full_name ?? 'System'}<span className="block text-xs text-slate-500">{event.actor_role}</span></Td>
              <Td className="font-mono text-xs">{event.action}</Td>
              <Td className="text-xs">{humanize(event.resource_type)}<span className="block font-mono text-slate-500">{event.resource_id?.slice(0, 8)}</span></Td>
              <Td><code className="block max-w-md truncate text-xs text-slate-600" title={JSON.stringify(event.metadata)}>{JSON.stringify(event.metadata)}</code></Td>
            </tr>
          ))}
        </DataTable>
        <Pagination page={page} pageSize={AUDIT_PAGE_SIZE} total={result.count ?? 0} basePath="/app/admin/audit" params={{ action, resource }} />
      </Card>
    </>
  );
}
