import Link from 'next/link';
import { PublicPage } from './site-chrome';
import { buttonVariants } from './ui/button';

export function ServiceUnavailable() {
  return <PublicPage><div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
    <h1 className="text-3xl font-semibold">Live records are not connected yet</h1>
    <p className="mt-4 text-slate-700">We cannot look up registry findings or confirmation records until the live service is connected. This does not mean a company has a clean record or an offer is verified.</p>
    <p className="mt-3 text-slate-700">You can explore offer analysis and compensation sharing using fictional data in the interactive demo.</p>
    <Link href="/demo" className={buttonVariants({ className: 'mt-6' })}>Explore the demo</Link>
  </div></PublicPage>;
}
