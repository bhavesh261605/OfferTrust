import type { Metadata } from 'next';
import { ResetPasswordForm } from '@/components/forms/auth-forms';
import { ProfileForm } from '@/components/settings/profile-form';
import { PageHeader } from '@/components/ui/display';
import { Card, CardBody, CardHeader, DetailList } from '@/components/ui/primitives';
import { ROLE_LABELS, permissionsFor } from '@/lib/auth/permissions';
import { formatDateTime, humanize } from '@/lib/format';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Profile & settings' };

export default async function SettingsPage() {
  const session = await requirePageSession();
  const { profile } = session;
  const events = unwrap(await session.supabase.from('audit_logs').select('id, action, created_at').eq('actor_id', session.userId).order('created_at', { ascending: false }).limit(10));
  return (
    <>
      <PageHeader title="Profile & settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Profile" />
          <CardBody><ProfileForm fullName={profile.full_name} headline={profile.headline ?? ''} /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Account" description="Your role is assigned by trusted server-side processes and cannot be changed here." />
          <CardBody>
            <DetailList items={[
              { label: 'Email', value: session.email },
              { label: 'Role', value: ROLE_LABELS[profile.role] },
              { label: 'Status', value: humanize(profile.status) },
              { label: 'Member since', value: formatDateTime(profile.created_at) },
              { label: 'Capabilities', value: permissionsFor(profile.role).length },
            ]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Change password" />
          <CardBody><ResetPasswordForm /></CardBody>
        </Card>
        <Card>
          <CardHeader title="Your recent security events" description="From the append-only audit log" />
          <ul className="divide-y divide-slate-100">
            {events.map((event) => (
              <li key={event.id} className="flex justify-between gap-2 px-5 py-2.5 text-sm"><span className="font-mono text-xs">{event.action}</span><span className="text-slate-600">{formatDateTime(event.created_at)}</span></li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
