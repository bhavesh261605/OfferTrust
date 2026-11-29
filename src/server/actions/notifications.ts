'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireActionSession } from '../auth';
import { runAction, unwrap, type ActionResult } from '../errors';

/** Marks the given notifications (or all unread ones) as read. RLS restricts to the caller. */
export async function markNotificationsRead(ids?: string[]): Promise<ActionResult<null>> {
  return runAction(async () => {
    const { supabase, userId } = await requireActionSession();
    const parsed = z.array(z.uuid()).max(100).optional().parse(ids);
    let query = supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', userId).is('read_at', null);
    if (parsed && parsed.length > 0) query = query.in('id', parsed);
    unwrap(await query);
    revalidatePath('/app/notifications');
    return null;
  });
}
