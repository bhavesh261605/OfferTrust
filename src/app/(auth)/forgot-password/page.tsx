import type { Metadata } from 'next';
import Link from 'next/link';
import { ForgotPasswordForm } from '@/components/forms/auth-forms';

export const metadata: Metadata = { title: 'Reset password' };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-slate-900">Reset your password</h1>
      <p className="mt-1 text-sm text-slate-600">We will email you a secure link. <Link href="/login" className="font-medium text-navy-700 hover:underline">Back to sign in</Link></p>
      <div className="mt-6"><ForgotPasswordForm /></div>
    </>
  );
}
