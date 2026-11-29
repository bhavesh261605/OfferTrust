import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { createUserClient } from '@/server/supabase/clients';

const ALLOWED_NEXT = new Set(['/app', '/reset-password']);
const OTP_TYPES = new Set<EmailOtpType>(['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email']);

/**
 * Email confirmation and password-recovery links (Supabase token_hash flow). The redirect
 * target is restricted to an allow-list to prevent open redirects.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const next = searchParams.get('next') ?? '/app';
  const target = ALLOWED_NEXT.has(next) ? next : '/app';

  if (tokenHash && type && OTP_TYPES.has(type)) {
    const supabase = await createUserClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(type === 'recovery' ? '/reset-password' : target, origin));
  }
  return NextResponse.redirect(new URL('/login?error=link', origin));
}
