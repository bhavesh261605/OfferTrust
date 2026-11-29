import type { Metadata } from 'next';
import Link from 'next/link';
import { SignInForm } from '@/components/forms/auth-forms';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold text-slate-900">Sign in to OfferTrust</h1>
      <p className="mt-1 text-sm text-slate-600">
        New here? <Link href="/signup" className="font-medium text-navy-700 hover:underline">Create an account</Link>
      </p>
      {error === 'link' ? (
        <p role="alert" className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          That link is invalid or has expired. Sign in or request a new link.
        </p>
      ) : null}
      <div className="mt-6"><SignInForm /></div>
    </>
  );
}
