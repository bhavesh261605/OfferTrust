import Link from 'next/link';
import { cn } from '@/lib/utils';

export function BrandMark({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden="true">
      <path d="M16 2.5 4.5 7v8.2c0 7.3 4.9 12.4 11.5 14.3 6.6-1.9 11.5-7 11.5-14.3V7L16 2.5Z" fill={inverted ? '#3460a8' : '#0f1d3a'} />
      <path d="M16 5.6 7.4 9v6.3c0 5.6 3.6 9.6 8.6 11.2 5-1.6 8.6-5.6 8.6-11.2V9L16 5.6Z" fill={inverted ? '#1e3a6b' : '#16294f'} />
      <path d="m11.2 16.2 3.4 3.4 6.4-7" fill="none" stroke="#34d399" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand({ href = '/', inverted = false }: { href?: string; inverted?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2 rounded-md" aria-label="OfferTrust home">
      <BrandMark inverted={inverted} />
      <span className={cn('text-lg font-semibold tracking-tight', inverted ? 'text-white' : 'text-navy-900')}>
        Offer<span className={inverted ? 'text-emerald-300' : 'text-emerald-700'}>Trust</span>
      </span>
    </Link>
  );
}
