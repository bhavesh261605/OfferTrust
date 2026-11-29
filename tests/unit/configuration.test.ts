import { afterEach, describe, expect, it, vi } from 'vitest';
import { backendConfigured, publicServerEnv } from '@/server/env';
import { jsonError } from '@/server/errors';
import { sessionCookieOptions } from '@/lib/auth/cookie-options';

afterEach(() => vi.unstubAllEnvs());

describe('backend configuration', () => {
  it('keeps server-side session cookies HttpOnly and secure on HTTPS', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://offertrust.example');
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax' });
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://localhost:3000');
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, secure: false });
  });
  it('does not treat example keys as a connected service', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'replace-with-anon-key');
    expect(backendConfigured()).toBe(false);
    expect(() => publicServerEnv()).toThrow('not connected');
  });
  it('allows user-scoped access without a service-role secret', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'public-test-key-at-least-20-characters');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect(backendConfigured()).toBe(true);
    expect(publicServerEnv()).not.toHaveProperty('SUPABASE_SERVICE_ROLE_KEY');
  });
  it('returns a safe 503 when the live service is unconfigured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    try { publicServerEnv(); throw new Error('Expected configuration to fail'); }
    catch (error) {
      const response = jsonError(error);
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
  });
});
