import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { z } from 'zod';
import { ReasonActionDialog } from '@/components/actions';
import { CaseStatusBadge, StatusBadge } from '@/components/status';
import { EmptyState, PageHeader } from '@/components/ui/display';
import { Alert, Card, CardHeader } from '@/components/ui/primitives';
import { FRAUD_CATEGORY_LABELS, type FraudCaseStatus } from '@/lib/domain/fraud-workflow';
import { formatDateTime } from '@/lib/format';
import { respondToCase } from '@/server/actions/company';
import { submitAppeal } from '@/server/actions/fraud';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { getAdminCompany } from '@/server/queries/company';
import type { Enums } from '@/types/database';
import { NoCompany } from '../no-company';

export const metadata: Metadata = { title: 'Cases about your company' };

const casesSchema = z.array(z.object({
  id: z.string(), caseNumber: z.string(), category: z.string(), entityReference: z.string(), title: z.string(), description: z.string(),
  status: z.string(), createdAt: z.string(), decisionSummary: z.string().nullable(), registryStatus: z.string().nullable(),
}));

export default async function CompanyReportsPage() {
  const session = await requirePageSession(['company_admin']);
  const company = await getAdminCompany(session);
  if (!company) return <><PageHeader title="Cases about your company" /><NoCompany /></>;
  const cases = casesSchema.parse(unwrap(await session.supabase.rpc('get_company_cases', { p_company_id: company.id })));

  return (
    <>
      <PageHeader title="Cases about your company" description="Reports concerning your company appear once a moderator begins reviewing them. You can respond to each allegation and appeal substantiated findings. Reporter identities are not disclosed." />
      <Card>
        <CardHeader title={company.name} />
        {cases.length === 0 ? <EmptyState icon={ShieldCheck} title="No cases under review" /> : (
          <ul className="divide-y divide-slate-100">
            {cases.map((item) => (
              <li key={item.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{item.caseNumber}</span>
                  <CaseStatusBadge status={item.status as FraudCaseStatus} />
                  {item.registryStatus ? <StatusBadge status={item.registryStatus} label={`Registry: ${item.registryStatus.replace('_', ' ')}`} /> : null}
                </div>
                <p className="text-sm font-medium text-slate-800">{item.title} · {FRAUD_CATEGORY_LABELS[item.category as Enums<'fraud_category'>]}</p>
                <p className="text-sm text-slate-700">{item.description}</p>
                <p className="text-xs text-slate-500">Concerning: {item.entityReference} · Filed {formatDateTime(item.createdAt)}</p>
                {item.decisionSummary ? <Alert tone="info" title="Decision">{item.decisionSummary}</Alert> : null}
                <div className="flex flex-wrap gap-2">
                  {item.status !== 'closed' ? (
                    <ReasonActionDialog action={respondToCase.bind(null, item.id)} triggerLabel="Respond" title={`Respond to ${item.caseNumber}`}
                      description="Your response is shared with the moderator and the reporter." reasonLabel="Response" minLength={20} confirmLabel="Submit response" successMessage="Response submitted." />
                  ) : null}
                  {item.status === 'substantiated' ? (
                    <ReasonActionDialog action={submitAppeal.bind(null, item.id)} triggerLabel="Appeal finding" title="Appeal the finding"
                      description="A different moderator will review the appeal. A published registry entry is marked as under appeal meanwhile." reasonLabel="Grounds for appeal"
                      minLength={20} confirmLabel="Submit appeal" successMessage="Appeal submitted." variant="danger" />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
