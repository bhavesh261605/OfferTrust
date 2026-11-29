import type { Metadata } from 'next';
import { FraudReportForm } from '@/components/fraud/fraud-forms';
import { PageHeader } from '@/components/ui/display';
import { Card, CardBody } from '@/components/ui/primitives';
import { firstParam } from '@/lib/utils';
import { uuidSchema } from '@/lib/validation/schemas';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'New fraud report' };

export default async function NewReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requirePageSession(['candidate', 'hr', 'company_admin', 'moderator']);
  const params = await searchParams;
  const documentParam = firstParam(params.document);
  const documentId = documentParam && uuidSchema.safeParse(documentParam).success ? documentParam : '';
  const [documents, companies] = await Promise.all([
    supabase.from('offer_documents').select('id, original_filename, company_id').eq('owner_id', userId).order('created_at', { ascending: false }).limit(100),
    supabase.from('companies').select('id, name').order('name').limit(500),
  ]);
  const docs = unwrap(documents);
  const linked = docs.find((doc) => doc.id === documentId);

  return (
    <>
      <PageHeader title="Report suspected recruitment fraud" description="Your identity is shared only with moderators. Companies concerned see the allegation, not who filed it." />
      <Card className="max-w-3xl">
        <CardBody>
          <FraudReportForm documents={docs} companies={unwrap(companies)} defaults={{
            entityType: linked || !documentId ? 'offer_document' : 'company',
            relatedDocumentId: linked?.id ?? '',
            relatedCompanyId: linked?.company_id ?? '',
            entityReference: linked ? `Offer document ${linked.original_filename}` : '',
            category: 'fake_offer_letter',
          }} />
        </CardBody>
      </Card>
    </>
  );
}
