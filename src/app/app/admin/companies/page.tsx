import { Building2 } from 'lucide-react';
import type { Metadata } from 'next';
import { ReasonActionDialog } from '@/components/actions';
import { StatusBadge } from '@/components/status';
import { DataTable, EmptyState, PageHeader, Td } from '@/components/ui/display';
import { Badge } from '@/components/ui/display';
import { Card, CardHeader } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/format';
import { reviewCompanyVerification } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Company reviews' };

const DECISIONS = [
  { value: 'approved', label: 'Approve — mark company verified' },
  { value: 'more_info_required', label: 'Request more information' },
  { value: 'rejected', label: 'Reject' },
];

export default async function CompanyReviewsPage() {
  const { supabase } = await requirePageSession(['moderator']);
  const requests = unwrap(await supabase.from('company_verification_requests')
    .select('*, companies(name, legal_name, email_domain, website, registration_number, headquarters), submitter:profiles!company_verification_requests_submitted_by_fkey(full_name, email)')
    .order('status').order('created_at', { ascending: false }).limit(100));
  const pending = requests.filter((r) => r.status === 'pending');
  const decided = requests.filter((r) => r.status !== 'pending').slice(0, 20);

  return (
    <>
      <PageHeader title="Company verification reviews" description="New companies never receive verified status automatically. Check registration details and the submitter's authority before approving." />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Pending" description={`${pending.length} awaiting review`} />
          {pending.length === 0 ? <EmptyState icon={Building2} title="No pending reviews" /> : (
            <ul className="divide-y divide-slate-100">
              {pending.map((request) => {
                const submitterDomain = request.submitter?.email.split('@')[1]?.toLowerCase();
                const domainMatch = submitterDomain === request.companies?.email_domain.toLowerCase();
                return (
                  <li key={request.id} className="grid gap-4 px-5 py-4 md:grid-cols-[1fr_auto]">
                    <div className="space-y-1 text-sm">
                      <p className="text-base font-semibold text-slate-900">{request.companies?.name}</p>
                      <p className="text-slate-700">{request.companies?.legal_name ?? 'Legal name not given'} · Reg. {request.companies?.registration_number ?? '—'} · {request.companies?.headquarters ?? '—'}</p>
                      <p className="text-slate-700">Domain {request.companies?.email_domain} {request.companies?.website ? `· ${request.companies.website}` : ''}</p>
                      <p className="text-slate-700">Submitted by {request.submitter?.full_name} ({request.submitter?.email}) <Badge tone={domainMatch ? 'success' : 'warning'}>{domainMatch ? 'Email domain matches' : 'Email domain differs'}</Badge></p>
                      <p className="whitespace-pre-line text-slate-800">“{request.statement}”</p>
                      {request.evidence_path ? <a href={`/api/files/company/${request.id}`} target="_blank" rel="noopener noreferrer" className="font-medium text-navy-700 underline">Open supporting document ({request.evidence_filename})</a> : <p className="text-slate-500">No document attached</p>}
                      <p className="text-xs text-slate-500">{formatDateTime(request.created_at)}</p>
                    </div>
                    <div><ReasonActionDialog action={reviewCompanyVerification.bind(null, request.id)} triggerLabel="Review" triggerVariant="primary" title={`Review ${request.companies?.name}`}
                      options={DECISIONS} reasonLabel="Reason (shared with the company)" minLength={10} confirmLabel="Record decision" successMessage="Decision recorded." /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Recently decided" />
          <DataTable caption="Recently decided company reviews" headers={['Company', 'Decision', 'Reason', 'Decided']}>
            {decided.map((request) => (
              <tr key={request.id}>
                <Td>{request.companies?.name}</Td>
                <Td><StatusBadge status={request.status} /></Td>
                <Td className="max-w-md">{request.decision_reason}</Td>
                <Td className="whitespace-nowrap">{formatDateTime(request.decided_at)}</Td>
              </tr>
            ))}
          </DataTable>
        </Card>
      </div>
    </>
  );
}
