import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { StatusTone } from '@/lib/domain/verification-state';
import { cn } from '@/lib/utils';

const toneClasses: Record<StatusTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-300',
  info: 'bg-sky-50 text-sky-800 ring-sky-200',
  pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warning: 'bg-orange-50 text-orange-800 ring-orange-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
};

const toneDot: Record<StatusTone, string> = {
  neutral: 'bg-slate-500', info: 'bg-sky-600', pending: 'bg-amber-500', success: 'bg-emerald-600', warning: 'bg-orange-600', danger: 'bg-red-600',
};

/** Status chip. The text label carries the meaning; colour is supplementary. */
export function Badge({ tone = 'neutral', children, className, title }: { tone?: StatusTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', toneClasses[tone], className)}>
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', toneDot[tone])} />
      {children}
    </span>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="text-xs font-semibold uppercase tracking-wider text-navy-600">{eyebrow}</p> : null}
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({ icon: Icon, title, description, action }: { icon: LucideIcon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="rounded-full bg-slate-100 p-3">
        <Icon className="size-6 text-slate-500" aria-hidden="true" />
      </div>
      <p className="mt-3 text-sm font-semibold text-slate-900">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-slate-600">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function StatCard({ label, value, hint, tone = 'neutral', href }: { label: string; value: number | string; hint?: string; tone?: StatusTone; href?: string }) {
  const accent: Record<StatusTone, string> = {
    neutral: 'border-l-slate-300', info: 'border-l-sky-500', pending: 'border-l-amber-500', success: 'border-l-emerald-600', warning: 'border-l-orange-500', danger: 'border-l-red-600',
  };
  const content = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-slate-600">{hint}</p> : null}
    </>
  );
  const classes = cn('block rounded-lg border border-l-4 border-slate-200 bg-white px-4 py-3 shadow-xs', accent[tone]);
  return href ? (
    <Link href={href} className={cn(classes, 'hover:border-slate-300 hover:bg-slate-50')}>{content}</Link>
  ) : (
    <div className={classes}>{content}</div>
  );
}

/** Accessible data table wrapper with horizontal scrolling on small screens. */
export function DataTable({ caption, headers, children, className }: { caption: string; headers: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-slate-50">
          <tr>
            {headers.map((header, index) => (
              <th key={index} scope="col" className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className }: { children: ReactNode; className?: string }) {
  return <td className={cn('px-4 py-3 align-top text-slate-800', className)}>{children}</td>;
}

/** Server-friendly pagination that preserves other query parameters. */
export function Pagination({ page, pageSize, total, basePath, params = {} }: {
  page: number;
  pageSize: number;
  total: number;
  basePath: string;
  params?: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (target: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
    search.set('page', String(target));
    return `${basePath}?${search.toString()}`;
  };
  const linkClass = 'inline-flex h-9 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 text-sm hover:bg-slate-50';
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
      <p className="text-sm text-slate-600">
        Page <span className="font-medium">{page}</span> of <span className="font-medium">{pages}</span> · {total} total
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link className={linkClass} href={href(page - 1)} rel="prev"><ChevronLeft className="size-4" aria-hidden="true" />Previous</Link>
        ) : null}
        {page < pages ? (
          <Link className={linkClass} href={href(page + 1)} rel="next">Next<ChevronRight className="size-4" aria-hidden="true" /></Link>
        ) : null}
      </div>
    </nav>
  );
}

/** Horizontal bar used in dashboards; values are also given as text for screen readers. */
export function BarList({ items, label }: { items: { label: string; value: number }[]; label: string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  return (
    <ul aria-label={label} className="space-y-2">
      {items.map((item) => (
        <li key={item.label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm">
          <span className="truncate text-slate-700">{item.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <span className="block h-full rounded-full bg-navy-600" style={{ width: `${(item.value / max) * 100}%` }} />
          </span>
          <span className="text-right font-medium tabular-nums text-slate-900">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}
