import type { Metadata } from 'next';
import { CompanyForm, CompanyVerificationForm } from '@/components/company/company-forms';
import { CompanyStatusBadge, StatusBadge } from '@/components/status';
import { PageHeader } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/format';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { getAdminCompany } from '@/server/queries/company';

export const metadata: Metadata = { title: 'Company profile' };

export default async function CompanyPage() {
  const session = await requirePageSession(['company_admin']);
  const company = await getAdminCompany(session);

  if (!company) {
    return (
      <>
        <PageHeader title="Register your company" description="New companies start unverified. A moderator reviews your submission before you can confirm offers or issue references." />
        <Card className="max-w-3xl"><CardBody><CompanyForm /></CardBody></Card>
      </>
    );
  }

  const history = unwrap(await session.supabase.from('company_verification_requests').select('*').eq('company_id', company.id).order('created_at', { ascending: false }));
  const canSubmit = ['unverified', 'rejected'].includes(company.verification_status);

  return (
    <>
      <PageHeader title={company.name} description={`Official domain ${company.email_domain}`} actions={<CompanyStatusBadge status={company.verification_status} />} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Company details" />
          <CardBody>
            <CompanyForm company={{
              id: company.id, name: company.name, legalName: company.legal_name ?? '', emailDomain: company.email_domain, website: company.website ?? '',
              registrationNumber: company.registration_number ?? '', industry: company.industry ?? '', headquarters: company.headquarters ?? '',
            }} />
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Verification" description="Verified companies can confirm offers, issue references and approve HR members." />
            <CardBody>
              {company.verification_status === 'verified' ? (
                <Alert tone="success" title="Verified">Verified on {formatDateTime(company.verified_at)}.</Alert>
              ) : company.verification_status === 'pending' ? (
                <Alert tone="info" title="Under review">A moderator is reviewing your submission.</Alert>
              ) : canSubmit ? <CompanyVerificationForm companyId={company.id} /> : (
                <Alert tone="danger" title="Suspended">This company is suspended. Contact the moderation team.</Alert>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Verification history" />
            <ul className="divide-y divide-slate-100">
              {history.length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No submissions yet.</li> : history.map((item) => (
                <li key={item.id} className="px-5 py-3 text-sm">
                  <div className="flex items-center gap-2"><StatusBadge status={item.status} /><span className="text-slate-600">{formatDateTime(item.created_at)}</span></div>
                  {item.evidence_path ? <a href={`/api/files/company/${item.id}`} target="_blank" rel="noopener noreferrer" className="text-navy-700 underline">{item.evidence_filename}</a> : null}
                  {item.decision_reason ? <p className="mt-1 text-slate-700">Moderator: {item.decision_reason}</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
