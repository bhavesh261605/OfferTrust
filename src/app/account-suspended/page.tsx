import type { Metadata } from 'next';
import { ShieldOff } from 'lucide-react';
import { Brand } from '@/components/brand';
import { signOut } from '@/server/actions/auth';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Account suspended' };

export default function AccountSuspendedPage() {
  return (
    <main id="main-content" className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <Brand />
      <div className="mt-8 rounded-lg border border-red-200 bg-white p-6">
        <ShieldOff className="size-8 text-red-700" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-semibold text-slate-900">Your account is suspended</h1>
        <p className="mt-2 text-sm text-slate-600">
          A moderator suspended this account under the platform policy. The reason was sent to you as a notification and recorded
          in the audit log. If you believe this is a mistake, contact the OfferTrust moderation team to request a review.
        </p>
        <form action={signOut} className="mt-6"><Button type="submit" variant="secondary">Sign out</Button></form>
      </div>
    </main>
  );
}
