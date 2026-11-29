import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('demo analyses risks and enforces simulated consent choices @public', async ({ page }, testInfo) => {
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'See trust take shape' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('low risk');
  await page.getByRole('button', { name: 'Suspicious offer', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('high risk');
  await expect(page.getByText('CMP-001', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Cross-account duplicate' }).click();
  await expect(page.getByText('DUP-002', { exact: false })).toBeVisible();
  const hr = page.getByRole('region', { name: 'HR view' });
  await expect(hr).toContainText('No compensation fields');
  await page.getByRole('button', { name: 'Approve selected fields' }).click();
  await expect(hr).toContainText('INR 24,00,000');
  await expect(hr).not.toContainText('INR 20,40,000');
  await page.getByRole('button', { name: 'Revoke access' }).click();
  await expect(hr).toContainText('Access: revoked');
  await expect(hr).not.toContainText('INR 24,00,000');
  await page.getByRole('button', { name: 'Approve selected fields' }).click();
  await page.getByRole('button', { name: 'Simulate expiry' }).click();
  await expect(hr).toContainText('Access: expired');
  await expect(hr).not.toContainText('INR 24,00,000');
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(audit.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('demo.png'), fullPage: true });
});

test('anonymous protected pages redirect with security headers @public', async ({ request }) => {
  const response = await request.get('/app/offers', { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toMatch(/\/login$/);
  expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
});
