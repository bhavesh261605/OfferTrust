import { Bell } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/actions';
import { EmptyState, PageHeader, Pagination } from '@/components/ui/display';
import { Card } from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/format';
import { cn, PAGE_SIZE, pageRange, parsePage } from '@/lib/utils';
import { markNotificationsRead } from '@/server/actions/notifications';
import { requirePageSession } from '@/server/auth';
import { unwrap } from '@/server/errors';

export const metadata: Metadata = { title: 'Notifications' };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, userId } = await requirePageSession();
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page);
  const result = await supabase.from('notifications').select('*', { count: 'exact' }).eq('user_id', userId).order('created_at', { ascending: false }).range(from, to);
  const items = unwrap(result);
  const unread = items.some((item) => !item.read_at);

  return (
    <>
      <PageHeader title="Notifications" actions={unread ? <ActionButton action={markNotificationsRead.bind(null, undefined)} label="Mark all as read" successMessage="All notifications marked as read." /> : null} />
      <Card>
        {items.length === 0 ? <EmptyState icon={Bell} title="No notifications" /> : (
          <ul className="divide-y divide-slate-100">
            {items.map((item) => (
              <li key={item.id} className={cn('px-5 py-4', !item.read_at && 'bg-navy-50/50')}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className={cn('text-sm', item.read_at ? 'text-slate-800' : 'font-semibold text-slate-900')}>
                    {!item.read_at ? <span className="sr-only">Unread: </span> : null}
                    {item.link ? <Link href={item.link} className="hover:underline">{item.title}</Link> : item.title}
                  </p>
                  <span className="text-xs text-slate-500">{formatDateTime(item.created_at)}</span>
                </div>
                {item.body ? <p className="mt-1 text-sm text-slate-600">{item.body}</p> : null}
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} pageSize={PAGE_SIZE} total={result.count ?? 0} basePath="/app/notifications" />
      </Card>
    </>
  );
}
