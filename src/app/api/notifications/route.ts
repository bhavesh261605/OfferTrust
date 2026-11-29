import { requireActionSession } from '@/server/auth';
import { jsonError, unwrap } from '@/server/errors';

export const runtime = 'nodejs';

/** Unread count and latest notifications for the bell menu (RLS-scoped to the caller). */
export async function GET(): Promise<Response> {
  try {
    const { supabase, userId } = await requireActionSession();
    const [latest, unread] = await Promise.all([
      supabase.from('notifications').select('id, kind, title, body, link, read_at, created_at')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(8),
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('read_at', null),
    ]);
    const items = unwrap(latest);
    if (unread.error) unwrap(unread);
    return Response.json({ unread: unread.count ?? 0, items }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return jsonError(error);
  }
}
