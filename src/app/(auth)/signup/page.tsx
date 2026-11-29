import type { Metadata } from 'next';
import Link from 'next/link';
import { SignUpForm } from '@/components/forms/auth-forms';

export const metadata: Metadata = { title: 'Create account' };

export default function SignUpPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-slate-900">Create your account</h1>
      <p className="mt-1 text-sm text-slate-600">
        Already registered? <Link href="/login" className="font-medium text-navy-700 hover:underline">Sign in</Link>
      </p>
      <div className="mt-6"><SignUpForm /></div>
    </>
  );
}
