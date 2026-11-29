import { defineConfig, devices } from '@playwright/test';

/**
 * Two suites:
 *  - "public" (tag @public): pages that render without a Supabase backend (landing, auth forms,
 *    verify form). Runs anywhere.
 *  - "full-stack": the seven demonstration scenarios and role boundaries. Requires a running
 *    Supabase stack (`supabase start` + migrations), `npm run seed` and DEMO_PASSWORD.
 */
const port = Number(process.env.PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;
const chrome = process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {};

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e-results.json' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    ...chrome,
  },
  projects: [
    { name: 'public', grep: /@public/ },
    { name: 'full-stack', grepInvert: /@public/ },
    { name: 'mobile-public', grep: /@public/, use: { ...devices['Pixel 7'], ...chrome } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `npx next start -p ${port}`, url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
