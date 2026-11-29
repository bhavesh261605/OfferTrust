import 'server-only';
import type { Tables } from '@/types/database';
import type { Session } from '../auth';
import { unwrap } from '../errors';

/** The company the signed-in administrator manages (first active admin membership). */
export async function getAdminCompany(session: Session): Promise<Tables<'companies'> | null> {
  const membership = unwrap(
    await session.supabase
      .from('company_members')
      .select('companies(*)')
      .eq('user_id', session.userId)
      .eq('member_role', 'admin')
      .eq('status', 'active')
      .order('created_at')
      .limit(1)
      .maybeSingle(),
  );
  return membership?.companies ?? null;
}
