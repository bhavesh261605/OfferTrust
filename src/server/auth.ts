import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { can, type AppRole, type Permission } from '@/lib/auth/permissions';
import type { Tables } from '@/types/database';
import { AppError } from './errors';
import { createUserClient, type AppSupabaseClient } from './supabase/clients';
import { cookies } from 'next/headers';

export interface Session {
  supabase: AppSupabaseClient;
  userId: string;
  email: string;
  profile: Tables<'profiles'>;
}

/**
 * Resolves the current user. `auth.getUser()` validates the access token with Supabase Auth
 * (it does not trust the cookie contents), and the role comes from the database profile —
 * never from client-supplied claims. Memoised per request.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  // No session cookies means no authentication request or backend configuration is needed.
  const cookieStore = await cookies();
  if (!cookieStore.getAll().some(({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name))) return null;
  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  if (!profile) return null;
  return { supabase, userId: data.user.id, email: data.user.email ?? profile.email, profile };
});

/** For pages: redirects anonymous users, blocks suspended accounts and enforces roles. */
export async function requirePageSession(roles?: readonly AppRole[]): Promise<Session> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.profile.status === 'suspended') redirect('/account-suspended');
  // Role mismatches return 404 so protected areas do not reveal their existence.
  if (roles && !roles.includes(session.profile.role)) notFound();
  return session;
}

/** For server actions and route handlers: throws AppError instead of redirecting. */
export async function requireActionSession(permission?: Permission): Promise<Session> {
  const session = await getSession();
  if (!session) throw new AppError('unauthenticated');
  if (session.profile.status !== 'active') throw new AppError('forbidden', 'Your account is suspended.');
  if (permission && !can(session.profile.role, permission)) throw new AppError('forbidden');
  return session;
}
