import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { Database } from '@/types/database';
import { publicServerEnv, serverEnv } from '../env';
import { sessionCookieOptions } from '@/lib/auth/cookie-options';

export type AppSupabaseClient = SupabaseClient<Database>;

/**
 * Request-scoped client acting as the signed-in user. Every query runs under the user's JWT,
 * so Row Level Security applies.
 */
export async function createUserClient(): Promise<AppSupabaseClient> {
  const env = publicServerEnv();
  const cookieStore = await cookies();
  return createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}

let adminClient: AppSupabaseClient | null = null;

/**
 * Service-role client. Server-only (guarded by `server-only`); used exclusively for trusted
 * operations after the caller has been authenticated: storing uploaded files, registering
 * server-computed fingerprints and running the analysis pipeline.
 */
export function createAdminClient(): AppSupabaseClient {
  if (adminClient) return adminClient;
  const env = serverEnv();
  adminClient = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return adminClient;
}
