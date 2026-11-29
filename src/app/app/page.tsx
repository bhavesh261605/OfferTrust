import type { Metadata } from 'next';
import { requirePageSession } from '@/server/auth';
import { AdminDashboard, CandidateDashboard, CompanyDashboard, HrDashboard } from './dashboards';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const session = await requirePageSession();
  switch (session.profile.role) {
    case 'candidate':
      return <CandidateDashboard session={session} />;
    case 'hr':
      return <HrDashboard session={session} />;
    case 'company_admin':
      return <CompanyDashboard session={session} />;
    case 'moderator':
      return <AdminDashboard session={session} />;
  }
}
