import { FileSearch } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { RiskBadge, VerificationBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Pagination, Td } from '@/components/ui/display';
import { Card, CardHeader } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/format';
import { PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Flagged offers' };

export default async function FlaggedDocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase } = await requirePageSession(['moderator']);
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page);
  // RLS limits moderators to documents under review (flagged, rejected, disputed or reported).
  const result = await supabase.from('offer_documents')
    .select('id, original_filename, verification_status, risk_level, risk_score, created_at, owner:profiles!offer_documents_owner_id_fkey(full_name)', { count: 'exact' })
    .order('risk_score', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).range(from, to);
  const documents = unwrap(result);

  return (
    <>
      <PageHeader title="Suspicious offer submissions" description="Documents flagged by analysis, disputed by a company or attached to a fraud report. Moderators can reject, keep flagged or clear them — only company confirmation verifies." />
      <Card>
        <CardHeader title="Review queue" description={`${result.count ?? 0} document(s)`} />
        {documents.length === 0 ? <EmptyState icon={FileSearch} title="Nothing to review" /> : (
          <DataTable caption="Documents under review" headers={['Document', 'Candidate', 'Status', 'Risk', 'Uploaded']}>
            {documents.map((doc) => (
              <tr key={doc.id}>
                <Td><Link href={`/app/admin/documents/${doc.id}`} className="font-medium text-navy-800 hover:underline">{doc.original_filename}</Link></Td>
                <Td>{doc.owner?.full_name}</Td>
                <Td><VerificationBadge status={doc.verification_status} /></Td>
                <Td><RiskBadge level={doc.risk_level} score={doc.risk_score} /></Td>
                <Td className="whitespace-nowrap">{formatDateTime(doc.created_at)}</Td>
              </tr>
            ))}
          </DataTable>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/admin/documents" />
      </Card>
    </>
  );
}
