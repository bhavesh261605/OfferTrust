import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'OfferTrust — Trust every offer. Verify every opportunity.', template: '%s · OfferTrust' },
  description: 'Secure recruitment offer verification, consent-based compensation sharing and an evidence-backed fraud registry.',
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { themeColor: '#0f1d3a', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading request headers opts every page into dynamic rendering, which the per-request
  // CSP nonce set by the proxy requires.
  await headers();
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-navy-800 focus:shadow-lg"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
