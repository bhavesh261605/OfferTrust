'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Page error', error.digest);
  }, [error]);
  return (
    <main id="main-content" className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-6">
      <h1 className="text-2xl font-semibold text-slate-900">Something went wrong</h1>
      <p className="mt-2 text-sm text-slate-600">The error was logged{error.digest ? ` (reference ${error.digest})` : ''}. Please try again.</p>
      <Button className="mt-6 w-fit" onClick={reset}>Try again</Button>
    </main>
  );
}
