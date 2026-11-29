import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn, uploadOffer, type DemoUser } from './helpers';

/** Role boundaries and authenticated-page accessibility against the seeded full stack. */

test('unauthenticated visitors are redirected to sign in', async ({ page }) => {
  await page.goto('/app/offers');
  await expect(page).toHaveURL(/\/login$/);
});

test('candidate registration requires email confirmation', async ({ page }) => {
  await page.goto('/signup');
  await page.getByLabel('Full name').fill('Riya Sen');
  await page.getByLabel(/Work or personal email/).fill(`riya.${Date.now()}@demo.offertrust.example`);
  await page.getByLabel(/^Password/).fill('correcthorse42');
  await page.getByLabel(/I agree/).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Check your inbox')).toBeVisible();
});

const FORBIDDEN: [DemoUser, string][] = [
  ['aarav', '/app/admin/cases'],
  ['aarav', '/app/company/confirmations'],
  ['sana', '/app/offers'],
  ['sana', '/app/admin/audit'],
  ['rohan', '/app/compensation'],
  ['anita', '/app/compensation'],
];

for (const [user, path] of FORBIDDEN) {
  test(`${user} cannot open ${path}`, async ({ page }) => {
    await signIn(page, user);
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  });
}

test('another user cannot open a candidate document file', async ({ page }) => {
  // Create this test's own document: test files must not depend on scenarios.spec
  // running first. Isha's image also avoids polluting Aarav's exact-duplicate scenario.
  await signIn(page, 'isha');
  const documentId = await uploadOffer(page, 'legit-offer-isha-nair.png');
  const own = await page.request.get(`/api/files/offer/${documentId}`, { maxRedirects: 0 });
  expect(own.status()).toBe(303);

  await signIn(page, 'sana');
  const other = await page.request.get(`/api/files/offer/${documentId}`, { maxRedirects: 0 });
  expect(other.status()).toBe(404);
});

const PAGES: [DemoUser, string][] = [
  ['aarav', '/app'], ['aarav', '/app/offers'], ['aarav', '/app/sharing'], ['aarav', '/app/compensation'],
  ['sana', '/app'], ['sana', '/app/hr/verifications'], ['rohan', '/app'], ['rohan', '/app/company/references'],
  ['anita', '/app'], ['anita', '/app/admin/cases'], ['anita', '/app/admin/audit'],
];

for (const [user, path] of PAGES) {
  test(`${path} as ${user} has no WCAG 2.2 AA violations`, async ({ page }) => {
    await signIn(page, user);
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
}
