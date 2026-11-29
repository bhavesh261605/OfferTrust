import Link from 'next/link';
import type { ReactNode } from 'react';
import { Brand } from './brand';
import { buttonVariants } from './ui/button';

export function SiteHeader() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Brand />
        <nav aria-label="Site" className="flex items-center gap-1 sm:gap-2">
          <Link href="/registry" className="hidden rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:block">Fraud registry</Link>
          <Link href="/verify" className="hidden rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 sm:block">Verify a record</Link>
          <Link href="/login" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>Sign in</Link>
          <Link href="/signup" className={buttonVariants({ size: 'sm' })}>Get started</Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-slate-600 sm:px-6 lg:px-8">
        <p>© {new Date().getUTCFullYear()} OfferTrust. Demonstration data is fictional.</p>
        <nav aria-label="Footer" className="flex gap-4">
          <Link href="/demo" className="hover:underline">Demo</Link>
          <Link href="/registry" className="hover:underline">Registry</Link>
          <Link href="/verify" className="hover:underline">Verify</Link>
          <Link href="/#privacy" className="hover:underline">Privacy approach</Link>
        </nav>
      </div>
    </footer>
  );
}

export function PublicPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  );
}
