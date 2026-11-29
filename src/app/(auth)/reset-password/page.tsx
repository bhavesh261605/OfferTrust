import type { Metadata } from 'next';
import { ResetPasswordForm } from '@/components/forms/auth-forms';

export const metadata: Metadata = { title: 'Choose a new password' };

export default function ResetPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-slate-900">Choose a new password</h1>
      <p className="mt-1 text-sm text-slate-600">You opened a secure recovery link. Set a new password to continue.</p>
      <div className="mt-6"><ResetPasswordForm /></div>
    </>
  );
}
