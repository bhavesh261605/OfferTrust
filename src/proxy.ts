import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { sessionCookieOptions } from '@/lib/auth/cookie-options';

function contentSecurityPolicy(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development';
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${supabaseUrl}`.trim(),
    "font-src 'self'",
    `connect-src 'self'${isDev ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

/**
 * Runs before every page request: issues a per-request CSP nonce and refreshes the Supabase
 * session cookie. Authorisation is NOT decided here — pages, actions and the database each
 * enforce it independently; this only redirects anonymous visitors away from /app early.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const forwardHeaders = () => {
    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', csp);
    return headers;
  };

  let response = NextResponse.next({ request: { headers: forwardHeaders() } });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const finish = (result: NextResponse) => {
    result.headers.set('Content-Security-Policy', csp);
    if (result !== response) {
      for (const cookie of response.cookies.getAll()) result.cookies.set(cookie);
    }
    return result;
  };

  const hasSessionCookie = request.cookies.getAll().some(({ name }) => /^sb-.+-auth-token(?:\.\d+)?$/.test(name));
  if (!hasSessionCookie && (request.nextUrl.pathname === '/app' || request.nextUrl.pathname.startsWith('/app/'))) {
    return finish(NextResponse.redirect(new URL('/login', request.url)));
  }
  if (url && key && hasSessionCookie) {
    const supabase = createServerClient(url, key, {
      cookieOptions: sessionCookieOptions(),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request: { headers: forwardHeaders() } });
          for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        },
      },
    });
    const { data } = await supabase.auth.getUser();
    const path = request.nextUrl.pathname;
    if (!data.user && path.startsWith('/app')) {
      const login = request.nextUrl.clone();
      login.pathname = '/login';
      login.search = '';
      return finish(NextResponse.redirect(login));
    }
    if (data.user && (path === '/login' || path === '/signup')) {
      const app = request.nextUrl.clone();
      app.pathname = '/app';
      app.search = '';
      return finish(NextResponse.redirect(app));
    }
  }

  return finish(response);
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
};
