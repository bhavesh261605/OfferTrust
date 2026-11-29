import type { ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { Providers } from '@/components/providers';
import { navigationFor } from '@/lib/auth/permissions';
import { requirePageSession } from '@/server/auth';

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const session = await requirePageSession();
  // Client data-fetching and toast providers are only needed inside the authenticated app.
  return (
    <Providers>
      <AppShell navigation={navigationFor(session.profile.role)} name={session.profile.full_name} role={session.profile.role}>
        {children}
      </AppShell>
    </Providers>
  );
}
