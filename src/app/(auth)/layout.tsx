import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-navy-900 p-10 text-white lg:flex">
        <Brand inverted />
        <div className="max-w-md">
          <p className="text-3xl font-semibold leading-tight">Trust every offer.<br />Verify every opportunity.</p>
          <ul className="mt-8 space-y-3 text-sm text-navy-100">
            <li>Server-side SHA-256 fingerprinting and duplicate detection for every offer letter.</li>
            <li>Company-confirmed verification — automated analysis is never treated as proof.</li>
            <li>Compensation stays private until you approve specific fields, for a limited time.</li>
          </ul>
        </div>
        <p className="text-xs text-navy-300">Every sensitive action is recorded in an append-only audit trail.</p>
      </div>
      <main id="main-content" className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><Brand /></div>
          {children}
          <p className="mt-8 text-center text-xs text-slate-600">
            <Link href="/registry" className="hover:underline">Verified fraud registry</Link>
            <span aria-hidden="true"> · </span>
            <Link href="/verify" className="hover:underline">Check a confirmation code</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
