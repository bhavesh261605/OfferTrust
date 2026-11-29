import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PublicPage } from '@/components/site-chrome';
import { StatusBadge } from '@/components/status';
import { PageHeader } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader, DetailList } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS, FRAUD_ENTITY_LABELS } from '@/lib/domain/fraud-workflow';
import { formatDate, formatDateTime, humanize } from '@/lib/format';
import { unwrap } from '@/server/errors';
import { createUserClient } from '@/server/supabase/clients';
import { backendConfigured } from '@/server/env';
import { ServiceUnavailable } from '@/components/service-unavailable';

export const metadata: Metadata = { title: 'Registry finding' };

export default async function RegistryEntryPage({ params }: { params: Promise<{ caseNumber: string }> }) {
  const { caseNumber } = await params;
  if (!/^OT-\d{4}-\d{6}$/.test(caseNumber)) notFound();
  if (!backendConfigured()) return <ServiceUnavailable />;
  const supabase = await createUserClient();
  const entry = unwrap(
    await supabase
      .from('fraud_registry')
      .select('case_number, entity_type, public_entity_reference, category, finding_summary, evidence_references, decision, investigated_at, reviewer_id, status, appeal_status, published_at, updated_at')
      .eq('case_number', caseNumber)
      .in('status', ['published', 'under_appeal'])
      .maybeSingle(),
  );
  if (!entry) notFound();

  return (
    <PublicPage>
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <p className="mb-4 text-sm"><Link href="/registry" className="font-medium text-navy-700 hover:underline">← Back to registry</Link></p>
        <PageHeader eyebrow={entry.case_number} title={entry.public_entity_reference} actions={<StatusBadge status={entry.status} label={entry.status === 'published' ? 'Substantiated finding' : 'Under appeal'} />} />
        {entry.status === 'under_appeal' ? (
          <Alert tone="warning" title="Under appeal" className="mb-6">An affected party has appealed this decision. A different moderator will review it.</Alert>
        ) : null}
        <Card>
          <CardHeader title="Finding" />
          <CardBody className="space-y-6">
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800">{entry.finding_summary}</p>
            <DetailList
              items={[
                { label: 'Entity type', value: FRAUD_ENTITY_LABELS[entry.entity_type] },
                { label: 'Category', value: FRAUD_CATEGORY_LABELS[entry.category] },
                { label: 'Decision', value: humanize(entry.decision) },
                { label: 'Appeal status', value: humanize(entry.appeal_status) },
                { label: 'Investigated', value: formatDate(entry.investigated_at) },
                { label: 'Reviewer reference', value: <span className="font-mono">MOD-{entry.reviewer_id.slice(0, 8).toUpperCase()}</span> },
                { label: 'Published', value: formatDateTime(entry.published_at) },
                { label: 'Last updated', value: formatDateTime(entry.updated_at) },
              ]}
            />
            <div>
              <h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">Evidence references</h2>
              <ul className="mt-2 space-y-1">
                {entry.evidence_references.map((reference) => (
                  <li key={reference} className="font-mono text-xs text-slate-700">{reference}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-slate-600">Evidence files remain private; references are fingerprints of the files reviewed by the moderator.</p>
            </div>
          </CardBody>
        </Card>
        <p className="mt-6 text-sm text-slate-600">
          Affected parties can appeal through their OfferTrust account. Corrections are recorded in the case history.
        </p>
      </div>
    </PublicPage>
  );
}
