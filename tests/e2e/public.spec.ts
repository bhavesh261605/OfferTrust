import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** Public pages that render without a backend. Includes WCAG 2.2 AA automated checks. */
const PUBLIC_PAGES = [
  { path: '/', heading: /Trust every offer/ },
  { path: '/login', heading: 'Sign in to OfferTrust' },
  { path: '/signup', heading: 'Create your account' },
  { path: '/forgot-password', heading: 'Reset your password' },
  { path: '/verify', heading: 'Verify a confirmation record' },
];

test.describe('public pages @public', () => {
  for (const page of PUBLIC_PAGES) {
    test(`${page.path} renders and has no WCAG 2.2 AA violations @public`, async ({ page: browser }) => {
      await browser.goto(page.path);
      await expect(browser.getByRole('heading', { level: 1, name: page.heading })).toBeVisible();
      const results = await new AxeBuilder({ page: browser }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s)`)).toEqual([]);
    });
  }

  test('skip link moves keyboard focus to the main content @public', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await skip.press('Enter');
    await expect(page).toHaveURL(/#main-content$/);
  });

  test('sign-up form reports validation errors accessibly @public', async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('button', { name: 'Create account' }).click();
    const name = page.getByLabel('Full name');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('Full name must be at least 2 characters')).toBeVisible();
    await expect(page.getByText('You must accept the terms to continue')).toBeVisible();
    await expect(page.getByRole('radio', { name: /Platform moderator/ })).toHaveCount(0);
  });

  test('security headers and a nonce-based CSP are sent @public', async ({ request }) => {
    const response = await request.get('/login');
    const headers = response.headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('unauthenticated API access is rejected @public', async ({ request }) => {
    const upload = await request.post('/api/documents', { multipart: { file: { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') } } });
    expect([401, 403]).toContain(upload.status());
    const file = await request.get('/api/files/offer/00000000-0000-4000-8000-000000000000');
    expect([401, 404]).toContain(file.status());
  });

  test('confirmation lookup form validates the code format @public', async ({ page }) => {
    await page.goto('/verify');
    const input = page.getByLabel('Confirmation code');
    await expect(input).toHaveAttribute('pattern', 'OTC-[A-Za-z0-9]{16}');
    await expect(page.getByText('Format: OTC- followed by 16 letters or digits.')).toBeVisible();
  });
});
