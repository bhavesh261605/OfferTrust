import { Building2, FileText, Inbox, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { z } from 'zod';
import { CaseStatusBadge, CompanyStatusBadge, RiskBadge, StatusBadge, VerificationBadge } from '@/components/status';
import { buttonVariants } from '@/components/ui/button';
import { BarList, DataTable, EmptyState, PageHeader, StatCard, Td } from '@/components/ui/display';
import { Alert, Card, CardBody, CardHeader } from '@/components/ui/primitives';
import { ROLE_LABELS, type AppRole } from '@/lib/auth/permissions';
import { fieldLabel, permissionState } from '@/lib/domain/consent';
import { formatDate, formatDateTime, humanize } from '@/lib/format';
import type { Session } from '@/server/auth';
import { unwrap } from '@/server/errors';
import { getAdminCompany } from '@/server/queries/company';

const myMetricsSchema = z.record(z.string(), z.number());

async function myMetrics(session: Session): Promise<Record<string, number>> {
  return myMetricsSchema.parse(unwrap(await session.supabase.rpc('get_my_metrics')));
}

export async function CandidateDashboard({ session }: { session: Session }) {
  const { supabase, userId } = session;
  const [metrics, recent, requests, permissions, access, reports] = await Promise.all([
    myMetrics(session),
    supabase.from('offer_documents').select('id, original_filename, verification_status, risk_level, risk_score, created_at').eq('owner_id', userId).order('created_at', { ascending: false }).limit(5),
    supabase.from('consent_requests').select('id, purpose, requested_fields, created_at, companies(name), hr:profiles!consent_requests_hr_user_id_fkey(full_name)').eq('candidate_id', userId).eq('status', 'pending').order('created_at', { ascending: false }).limit(5),
    supabase.from('consent_permissions').select('id, granted_fields, expires_at, revoked_at, hr:profiles!consent_permissions_hr_user_id_fkey(full_name)').eq('candidate_id', userId).is('revoked_at', null).gt('expires_at', new Date().toISOString()).order('expires_at').limit(5),
    supabase.from('compensation_access_logs').select('id, outcome, accessed_at, accessor:profiles!compensation_access_logs_accessor_id_fkey(full_name)').eq('candidate_id', userId).order('accessed_at', { ascending: false }).limit(5),
    supabase.from('fraud_reports').select('id, case_number, title, status').eq('reporter_id', userId).order('created_at', { ascending: false }).limit(3),
  ]);
  const uploads = unwrap(recent);
  const incoming = unwrap(requests);

  return (
    <>
      <PageHeader eyebrow={ROLE_LABELS.candidate} title={`Welcome, ${session.profile.full_name.split(' ')[0]}`} description="Your offers, sharing permissions and reports at a glance."
        actions={<><Link href="/app/offers" className={buttonVariants({ size: 'sm' })}>Upload offer</Link><Link href="/app/reports/new" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>Report fraud</Link></>} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total offers" value={metrics.totalOffers ?? 0} href="/app/offers" />
        <StatCard label="Verified" value={metrics.verifiedOffers ?? 0} tone="success" href="/app/offers?status=verified" />
        <StatCard label="Pending" value={metrics.pendingOffers ?? 0} tone="pending" href="/app/offers?status=pending" />
        <StatCard label="Flagged" value={metrics.flaggedOffers ?? 0} tone="danger" href="/app/offers?status=flagged" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Recent uploads" action={<Link href="/app/offers" className="text-sm font-medium text-navy-700 hover:underline">View all</Link>} />
          {uploads.length === 0 ? <EmptyState icon={FileText} title="No offers uploaded" /> : (
            <ul className="divide-y divide-slate-100">
              {uploads.map((doc) => (
                <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <Link href={`/app/offers/${doc.id}`} className="font-medium text-navy-800 hover:underline">{doc.original_filename}</Link>
                  <span className="flex gap-2"><VerificationBadge status={doc.verification_status} /><RiskBadge level={doc.risk_level} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Incoming consent requests" description={`${metrics.incomingConsentRequests ?? 0} pending`} action={<Link href="/app/sharing" className="text-sm font-medium text-navy-700 hover:underline">Respond</Link>} />
          {incoming.length === 0 ? <EmptyState icon={Inbox} title="No pending requests" /> : (
            <ul className="divide-y divide-slate-100">
              {incoming.map((request) => (
                <li key={request.id} className="px-5 py-3 text-sm">
                  <p className="font-medium text-slate-900">{request.hr?.full_name} · {request.companies?.name}</p>
                  <p className="text-slate-600">{request.requested_fields.map(fieldLabel).join(', ')}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Active sharing permissions" description={`${metrics.activePermissionsGranted ?? 0} active`} />
          <ul className="divide-y divide-slate-100">
            {unwrap(permissions).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">You are not sharing compensation with anyone.</li> : unwrap(permissions).map((p) => (
              <li key={p.id} className="flex justify-between gap-2 px-5 py-3 text-sm"><span>{p.hr?.full_name} · {p.granted_fields.map(fieldLabel).join(', ')}</span><span className="text-slate-600">until {formatDate(p.expires_at)}</span></li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recent access history" description={`${metrics.accessEvents30Days ?? 0} access attempts in 30 days`} />
          <ul className="divide-y divide-slate-100">
            {unwrap(access).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No access attempts.</li> : unwrap(access).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><span>{a.accessor?.full_name}</span><span className="flex items-center gap-2"><StatusBadge status={a.outcome} /><span className="text-slate-600">{formatDateTime(a.accessed_at)}</span></span></li>
            ))}
          </ul>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Your fraud reports" action={<Link href="/app/reports" className="text-sm font-medium text-navy-700 hover:underline">All reports</Link>} />
          <ul className="divide-y divide-slate-100">
            {unwrap(reports).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No reports filed.</li> : unwrap(reports).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><Link href={`/app/reports/${r.id}`} className="font-medium text-navy-800 hover:underline">{r.case_number} · {r.title}</Link><CaseStatusBadge status={r.status} /></li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

export async function HrDashboard({ session }: { session: Session }) {
  const { supabase, userId } = session;
  const [metrics, memberships, checks, permissions, reports] = await Promise.all([
    myMetrics(session),
    supabase.from('company_members').select('id, status, companies(name, verification_status)').eq('user_id', userId),
    supabase.from('verification_requests').select('id, offer_reference, status, created_at, companies(name)').eq('requested_by', userId).eq('kind', 'reference_check').order('created_at', { ascending: false }).limit(5),
    supabase.from('consent_permissions').select('id, granted_fields, expires_at, revoked_at, candidate:profiles!consent_permissions_candidate_id_fkey(full_name)').eq('hr_user_id', userId).order('granted_at', { ascending: false }).limit(5),
    supabase.from('fraud_reports').select('id, case_number, title, status').eq('reporter_id', userId).order('created_at', { ascending: false }).limit(3),
  ]);
  const mine = unwrap(memberships);
  const active = mine.filter((m) => m.status === 'active' && m.companies?.verification_status === 'verified');

  return (
    <>
      <PageHeader eyebrow={ROLE_LABELS.hr} title={`Welcome, ${session.profile.full_name.split(' ')[0]}`} description="Reference checks, consent requests and authorised candidate information."
        actions={<><Link href="/app/hr/verifications" className={buttonVariants({ size: 'sm' })}>Request verification</Link><Link href="/app/sharing" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>Request compensation access</Link></>} />
      {active.length === 0 ? <Alert tone="warning" className="mb-6" title="No verified company membership">Join a verified company to unlock reference checks and consent requests. <Link href="/app/hr/company" className="font-medium underline">Find your company</Link></Alert> : null}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Pending reference checks" value={metrics.openReferenceChecks ?? 0} tone="pending" href="/app/hr/verifications" />
        <StatCard label="Completed checks" value={metrics.completedReferenceChecks ?? 0} tone="success" href="/app/hr/verifications" />
        <StatCard label="Pending consent requests" value={metrics.outgoingConsentRequests ?? 0} tone="pending" href="/app/sharing" />
        <StatCard label="Active permissions" value={metrics.activePermissionsReceived ?? 0} tone="info" href="/app/sharing" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Company verification status" />
          <ul className="divide-y divide-slate-100">
            {mine.length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No memberships yet.</li> : mine.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><span className="font-medium">{m.companies?.name}</span><span className="flex gap-2">{m.companies ? <CompanyStatusBadge status={m.companies.verification_status} /> : null}<StatusBadge status={m.status} /></span></li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recent verification activity" />
          <ul className="divide-y divide-slate-100">
            {unwrap(checks).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No reference checks yet.</li> : unwrap(checks).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><span><span className="font-mono">{c.offer_reference}</span> · {c.companies?.name}</span><StatusBadge status={c.status} /></li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Authorised candidate information" action={<Link href="/app/sharing" className="text-sm font-medium text-navy-700 hover:underline">Open</Link>} />
          <ul className="divide-y divide-slate-100">
            {unwrap(permissions).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No permissions granted to you.</li> : unwrap(permissions).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><span>{p.candidate?.full_name} · {p.granted_fields.map(fieldLabel).join(', ')}</span><StatusBadge status={permissionState(p)} /></li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Reported suspicious activity" action={<Link href="/app/reports/new" className="text-sm font-medium text-navy-700 hover:underline">Report</Link>} />
          <ul className="divide-y divide-slate-100">
            {unwrap(reports).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No reports filed.</li> : unwrap(reports).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><Link href={`/app/reports/${r.id}`} className="text-navy-800 hover:underline">{r.case_number} · {r.title}</Link><CaseStatusBadge status={r.status} /></li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

const companyMetricsSchema = z.record(z.string(), z.number());

export async function CompanyDashboard({ session }: { session: Session }) {
  const company = await getAdminCompany(session);
  if (!company) {
    return (
      <>
        <PageHeader eyebrow={ROLE_LABELS.company_admin} title="Set up your company" />
        <Card><EmptyState icon={Building2} title="No company registered yet" description="Register your company and submit it for verification to start confirming offers."
          action={<Link href="/app/company" className={buttonVariants({ size: 'sm' })}>Register company</Link>} /></Card>
      </>
    );
  }
  const { supabase } = session;
  const verified = company.verification_status === 'verified';
  const [metricsRaw, pending, references] = await Promise.all([
    verified ? supabase.rpc('get_company_metrics', { p_company_id: company.id }) : Promise.resolve({ data: {}, error: null }),
    supabase.from('verification_requests').select('id, kind, offer_reference, candidate_name, created_at').eq('company_id', company.id).eq('status', 'awaiting_company').order('created_at').limit(5),
    supabase.from('offer_references').select('id, reference_code, candidate_name, status, issue_date').eq('company_id', company.id).order('created_at', { ascending: false }).limit(5),
  ]);
  const metrics = companyMetricsSchema.parse(unwrap(metricsRaw) ?? {});

  return (
    <>
      <PageHeader eyebrow={ROLE_LABELS.company_admin} title={company.name} description={`Domain ${company.email_domain}`} actions={<CompanyStatusBadge status={company.verification_status} />} />
      {!verified ? <Alert tone="warning" className="mb-6" title="Verification required">Confirmations, references and HR approvals unlock after a moderator verifies your company. <Link href="/app/company" className="font-medium underline">Check status</Link></Alert> : null}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Awaiting confirmation" value={metrics.pendingConfirmations ?? 0} tone="pending" href="/app/company/confirmations" />
        <StatCard label="Offers confirmed" value={metrics.confirmed ?? 0} tone="success" hint={`${metrics.disputed ?? 0} disputed`} href="/app/company/confirmations" />
        <StatCard label="References issued" value={metrics.issuedReferences ?? 0} tone="info" hint={`${metrics.confirmedReferences ?? 0} confirmed`} href="/app/company/references" />
        <StatCard label="HR members" value={metrics.activeMembers ?? 0} hint={`${metrics.pendingMembers ?? 0} pending`} href="/app/company/members" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Offer confirmation requests" action={<Link href="/app/company/confirmations" className="text-sm font-medium text-navy-700 hover:underline">All requests</Link>} />
          <ul className="divide-y divide-slate-100">
            {unwrap(pending).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">Nothing awaiting your response.</li> : unwrap(pending).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><Link href={`/app/company/confirmations/${r.id}`} className="font-medium text-navy-800 hover:underline">{r.offer_reference ?? 'No reference'} · {r.candidate_name ?? 'Unknown'}</Link><span className="text-slate-600">{humanize(r.kind)}</span></li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Issued offer references" action={<Link href="/app/company/references" className="text-sm font-medium text-navy-700 hover:underline">Manage</Link>} />
          <ul className="divide-y divide-slate-100">
            {unwrap(references).length === 0 ? <li className="px-5 py-4 text-sm text-slate-600">No references issued.</li> : unwrap(references).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm"><span><span className="font-mono">{r.reference_code}</span> · {r.candidate_name}</span><StatusBadge status={r.status} /></li>
            ))}
          </ul>
        </Card>
        <Card className="lg:col-span-2">
          <CardBody className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-700"><ShieldAlert className="mr-2 inline size-4 text-slate-500" aria-hidden="true" />{metrics.openCases ?? 0} fraud case(s) concerning your company are open.</p>
            <Link href="/app/company/reports" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>Review cases</Link>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

const adminMetricsSchema = z.object({
  totalUsers: z.number(), usersByRole: z.record(z.string(), z.number()), totalCompanies: z.number(), verifiedCompanies: z.number(),
  pendingCompanyReviews: z.number(), uploadedOffers: z.number(), verifiedOffers: z.number(), flaggedOffers: z.number(), rejectedOffers: z.number(),
  duplicateDetections: z.number(), pendingInvestigations: z.number(), substantiatedFindings: z.number(), registryEntries: z.number(),
  pendingAppeals: z.number(), uploadsLast14Days: z.array(z.object({ day: z.string(), count: z.number() })),
});

export async function AdminDashboard({ session }: { session: Session }) {
  const { supabase } = session;
  const [raw, cases] = await Promise.all([
    supabase.rpc('get_admin_metrics'),
    supabase.from('fraud_reports').select('id, case_number, title, status, created_at').in('status', ['submitted', 'under_review', 'additional_evidence_required', 'appealed']).order('created_at').limit(6),
  ]);
  const m = adminMetricsSchema.parse(unwrap(raw));

  return (
    <>
      <PageHeader eyebrow={ROLE_LABELS.moderator} title="Platform overview" description="All figures are computed live from the database." />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Users" value={m.totalUsers} href="/app/admin/users" />
        <StatCard label="Companies" value={m.totalCompanies} hint={`${m.verifiedCompanies} verified`} href="/app/admin/companies" />
        <StatCard label="Uploaded offers" value={m.uploadedOffers} hint={`${m.verifiedOffers} verified`} tone="success" />
        <StatCard label="Duplicate detections" value={m.duplicateDetections} tone="warning" href="/app/admin/documents" />
        <StatCard label="Flagged offers" value={m.flaggedOffers} tone="danger" href="/app/admin/documents" />
        <StatCard label="Pending company reviews" value={m.pendingCompanyReviews} tone="pending" href="/app/admin/companies" />
        <StatCard label="Open investigations" value={m.pendingInvestigations} tone="pending" href="/app/admin/cases" />
        <StatCard label="Substantiated findings" value={m.substantiatedFindings} tone="danger" href="/app/admin/cases?status=substantiated" />
        <StatCard label="Registry entries" value={m.registryEntries} href="/app/admin/registry" />
        <StatCard label="Pending appeals" value={m.pendingAppeals} tone="warning" href="/app/admin/appeals" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Uploads in the last 14 days" />
          <CardBody><BarList label="Offer uploads per day" items={m.uploadsLast14Days.map((d) => ({ label: formatDate(d.day), value: d.count }))} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Users by role" />
          <CardBody><BarList label="Users by role" items={Object.entries(m.usersByRole).map(([role, value]) => ({ label: ROLE_LABELS[role as AppRole] ?? role, value }))} /></CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Oldest open investigations" action={<Link href="/app/admin/cases" className="text-sm font-medium text-navy-700 hover:underline">All cases</Link>} />
          {unwrap(cases).length === 0 ? <EmptyState icon={ShieldAlert} title="No open investigations" /> : (
            <DataTable caption="Open investigations" headers={['Case', 'Status', 'Submitted']}>
              {unwrap(cases).map((c) => (
                <tr key={c.id}>
                  <Td><Link href={`/app/admin/cases/${c.id}`} className="font-medium text-navy-800 hover:underline">{c.case_number}</Link><span className="block text-xs text-slate-600">{c.title}</span></Td>
                  <Td><CaseStatusBadge status={c.status} /></Td>
                  <Td className="whitespace-nowrap">{formatDateTime(c.created_at)}</Td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>
      </div>
    </>
  );
}
