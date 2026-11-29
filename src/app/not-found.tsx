import Link from 'next/link';
import { Brand } from '@/components/brand';
import { buttonVariants } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main id="main-content" className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <Brand />
      <h1 className="mt-8 text-2xl font-semibold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">The page does not exist or you do not have access to it.</p>
      <Link href="/app" className={`${buttonVariants()} mt-6 w-fit`}>Go to dashboard</Link>
    </main>
  );
}
