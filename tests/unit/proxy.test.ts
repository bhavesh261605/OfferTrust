import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const auth = vi.hoisted(() => ({ user: null as null | { id: string }, calls: 0 }));
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: { setAll: (values: { name: string; value: string; options: { path: string } }[]) => void } }) => ({
    auth: { getUser: async () => {
      auth.calls += 1;
      options.cookies.setAll([{ name: 'sb-demo-auth-token', value: 'refreshed', options: { path: '/' } }]);
      return { data: { user: auth.user } };
    } },
  }),
}));
import { proxy } from '@/proxy';

afterEach(() => { vi.unstubAllEnvs(); auth.user = null; auth.calls = 0; });

describe('session proxy', () => {
  it('redirects anonymous protected pages without contacting the backend', async () => {
    const response = await proxy(new NextRequest('https://offertrust.example/app/offers'));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://offertrust.example/login');
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(auth.calls).toBe(0);
  });

  it('keeps refreshed session cookies and CSP on an authenticated redirect', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key');
    auth.user = { id: 'user-1' };
    const response = await proxy(new NextRequest('https://offertrust.example/login', {
      headers: { cookie: 'sb-demo-auth-token=old' },
    }));
    expect(response.headers.get('location')).toBe('https://offertrust.example/app');
    expect(response.cookies.get('sb-demo-auth-token')?.value).toBe('refreshed');
    expect(response.headers.get('content-security-policy')).toContain('nonce-');
    expect(auth.calls).toBe(1);
  });

  it('does not send anonymous demo visits to the backend', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public-key');
    const response = await proxy(new NextRequest('https://offertrust.example/demo'));
    expect(response.status).toBe(200);
    expect(auth.calls).toBe(0);
  });
});
