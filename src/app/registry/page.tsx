import { Search, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/site-chrome';
import { StatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader, Pagination } from '@/components/ui/display';
import { Card, Input, Select } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS, FRAUD_ENTITY_LABELS } from '@/lib/domain/fraud-workflow';
import { formatDate } from '@/lib/format';
import { escapeLike, firstParam, PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { Constants } from '@/types/database';
import { unwrap } from '@/server/errors';
import { createUserClient } from '@/server/supabase/clients';
import { backendConfigured } from '@/server/env';
import { ServiceUnavailable } from '@/components/service-unavailable';

export const metadata: Metadata = { title: 'Verified fraud registry' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function RegistryPage({ searchParams }: { searchParams: SearchParams }) {
  if (!backendConfigured()) return <ServiceUnavailable />;
  const params = await searchParams;
  const page = parsePage(params.page);
  const q = firstParam(params.q)?.trim() ?? '';
  const category = firstParam(params.category) ?? '';
  const { from, to } = pageRange(page);

  const supabase = await createUserClient();
  let query = supabase
    .from('fraud_registry')
    .select('id, case_number, entity_type, public_entity_reference, category, finding_summary, status, appeal_status, investigated_at, updated_at', { count: 'exact' })
    .in('status', ['published', 'under_appeal'])
    .order('published_at', { ascending: false })
    .range(from, to);
  if (q) query = query.ilike('public_entity_reference', `%${escapeLike(q)}%`);
  if ((Constants.public.Enums.fraud_category as readonly string[]).includes(category)) {
    query = query.eq('category', category as (typeof Constants.public.Enums.fraud_category)[number]);
  }
  const result = await query;
  const entries = unwrap(result);

  return (
    <PublicPage>
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <PageHeader
          eyebrow="Public record"
          title="Verified fraud registry"
          description="Findings published here were substantiated by a moderator investigation with evidence on file. Unverified allegations are never listed. Every entry can be appealed."
        />
        <form method="get" role="search" className="mb-6 grid gap-3 sm:grid-cols-[1fr_16rem_auto]">
          <label htmlFor="registry-q" className="sr-only">Search by company, domain or website</label>
          <Input id="registry-q" name="q" defaultValue={q} placeholder="Search company, domain or website" />
          <label htmlFor="registry-category" className="sr-only">Category</label>
          <Select id="registry-category" name="category" defaultValue={category}>
            <option value="">All categories</option>
            {Object.entries(FRAUD_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <Button type="submit" variant="secondary"><Search aria-hidden="true" />Search</Button>
        </form>
        <Card>
          {entries.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="No published findings match" description="Try a different search, or check back later." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {entries.map((entry) => (
                <li key={entry.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/registry/${entry.case_number}`} className="font-semibold text-navy-800 hover:underline">{entry.public_entity_reference}</Link>
                    <StatusBadge status={entry.status} label={entry.status === 'published' ? 'Substantiated' : 'Under appeal'} />
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {entry.case_number} · {FRAUD_ENTITY_LABELS[entry.entity_type]} · {FRAUD_CATEGORY_LABELS[entry.category]} · Investigated {formatDate(entry.investigated_at)}
                  </p>
                  <p className="mt-2 line-clamp-2 text-sm text-slate-700">{entry.finding_summary}</p>
                </li>
              ))}
            </ul>
          )}
          <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/registry" params={{ q, category }} />
        </Card>
      </div>
    </PublicPage>
  );
}
