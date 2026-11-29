import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { DEMO_ACCOUNTS } from '../../scripts/demo-constants';

export const DEMO_DOCS = resolve(__dirname, '../../demo/documents');
export type DemoUser = keyof typeof DEMO_ACCOUNTS;

export function demoPassword(): string {
  const password = process.env.DEMO_PASSWORD;
  if (!password) throw new Error('Set DEMO_PASSWORD to the password used by `npm run seed`.');
  return password;
}

export async function signIn(page: Page, user: DemoUser): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(DEMO_ACCOUNTS[user].email);
  await page.getByLabel('Password').fill(demoPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

export async function uploadOffer(page: Page, fileName: string): Promise<string> {
  await page.goto('/app/offers');
  await page.getByLabel(/Choose an offer letter/).setInputFiles(resolve(DEMO_DOCS, fileName));
  await page.getByRole('button', { name: 'Upload and analyse' }).click();
  await expect(page).toHaveURL(/\/app\/offers\/[0-9a-f-]{36}$/);
  // Wait for asynchronous OCR + analysis to finish and the page to refresh.
  await expect(page.getByText('Extracting text and analysing the document…')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Automated analysis' })).toBeVisible();
  return page.url().split('/').pop()!;
}
