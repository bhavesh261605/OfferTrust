/** All authentication happens server-side; browser JavaScript never needs the session token. */
export function sessionCookieOptions() {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const localHttp = site ? /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/.test(site) : false;
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: site?.startsWith('https://') || (process.env.NODE_ENV === 'production' && !localHttp),
    path: '/',
  };
}
