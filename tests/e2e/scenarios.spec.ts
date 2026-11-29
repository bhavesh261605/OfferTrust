import { expect, test } from '@playwright/test';
import { DEMO, DEMO_ACCOUNTS } from '../../scripts/demo-constants';
import { DEMO_DOCS, signIn, uploadOffer } from './helpers';

/**
 * The seven demonstration scenarios, executed through the real application against a running
 * Supabase stack seeded with `npm run seed`. Run on a freshly seeded database.
 */
test.describe.configure({ mode: 'serial' });

let legitDocumentId = '';
let confirmationCode = '';

test('Scenario 1: legitimate offer is fingerprinted, analysed and verified by company confirmation', async ({ page }) => {
  await signIn(page, 'aarav');
  legitDocumentId = await uploadOffer(page, 'legit-offer-aarav-mehta.pdf');
  await expect(page.getByText(/SHA-256 fingerprint/)).toBeVisible();
  await expect(page.getByText('REF-003')).toBeVisible();
  await expect(page.getByText(/Low risk/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Request verification' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Issuing company').selectOption({ label: `${DEMO.companyName} (${DEMO.companyDomain})` });
  await dialog.getByLabel(/Share the compensation figures/).check();
  await dialog.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Awaiting company')).toBeVisible();

  await signIn(page, 'rohan');
  await page.goto('/app/company/confirmations');
  await page.getByRole('link', { name: DEMO.legitReference }).first().click();
  await expect(page.getByText('Aarav Mehta').first()).toBeVisible();
  await expect(page.getByText('Candidate name: matches your record')).toBeVisible();
  await page.getByLabel('Offer reference').check();
  await page.getByLabel('Compensation').check();
  await page.getByRole('button', { name: 'Confirm offer' }).click();
  const recorded = page.getByRole('status').filter({ hasText: 'Confirmation code' });
  await expect(recorded).toBeVisible();
  confirmationCode = (await recorded.textContent())?.match(/OTC-[A-F0-9]{16}/)?.[0] ?? '';
  expect(confirmationCode).not.toBe('');

  await signIn(page, 'aarav');
  await page.goto(`/app/offers/${legitDocumentId}`);
  await expect(page.getByText('Verified').first()).toBeVisible();
  await expect(page.getByRole('link', { name: confirmationCode })).toBeVisible();

  await page.goto(`/verify/${confirmationCode}`);
  await expect(page.getByRole('heading', { name: `Confirmed by ${DEMO.companyName}` })).toBeVisible();
  await expect(page.getByText('Aarav Mehta')).toHaveCount(0);
});

test('Scenario 2: uploading the same document again is detected as an exact duplicate', async ({ page }) => {
  await signIn(page, 'aarav');
  await uploadOffer(page, 'legit-offer-aarav-mehta.pdf');
  await expect(page.getByText('Exact duplicate', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: `document ${legitDocumentId.slice(0, 8)}` })).toBeVisible();
  await expect(page.getByText('DUP-001')).toBeVisible();
});

test('Scenario 3: suspicious offer is flagged with explainable findings and an investigation is opened', async ({ page }) => {
  await signIn(page, 'aarav');
  await uploadOffer(page, 'suspicious-offer-aarav-mehta.pdf');
  await expect(page.getByText('Flagged for suspicious inconsistencies')).toBeVisible();
  for (const rule of ['CMP-001', 'DATE-001', 'MAIL-003', 'REF-001', 'DOC-003']) {
    await expect(page.getByText(rule, { exact: true })).toBeVisible();
  }

  await page.getByRole('link', { name: /Report \/ investigate/ }).click();
  await page.getByLabel('Title').fill('Offer demanding an onboarding deposit');
  await page.getByLabel('What happened?').fill('The offer came from northwindlabs-careers.example and asked for a refundable deposit of INR 25,000 within 24 hours.');
  await page.getByRole('button', { name: 'Submit report' }).click();
  await expect(page).toHaveURL(/\/app\/reports\/[0-9a-f-]{36}$/);

  // Scenario 6 (part 1): supporting evidence is uploaded securely.
  await page.getByLabel('Evidence file').setInputFiles(`${DEMO_DOCS}/evidence-recruiter-chat.png`);
  await page.getByLabel('Description (optional)').fill('Recruiter chat requesting payment');
  await page.getByRole('button', { name: 'Upload evidence' }).click();
  await expect(page.getByRole('link', { name: 'evidence-recruiter-chat.png' })).toBeVisible();
});

test('Scenario 4: HR sees only the compensation fields the candidate approved', async ({ page }) => {
  await signIn(page, 'aarav');
  await page.goto(`/app/offers/${legitDocumentId}`);
  await page.getByRole('button', { name: 'Add to compensation records' }).click();
  await expect(page).toHaveURL(/\/app\/compensation$/);

  await signIn(page, 'sana');
  await page.goto('/app/sharing');
  await page.getByRole('button', { name: 'New access request' }).click();
  const request = page.getByRole('dialog');
  await request.getByLabel('Candidate email').fill(DEMO_ACCOUNTS.aarav.email);
  await request.getByLabel('Location').check();
  await request.getByLabel('Purpose').fill('Validate the competing offer shared during salary negotiation.');
  await request.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('cell', { name: /Aarav Mehta/ })).toBeVisible();

  await signIn(page, 'aarav');
  await page.goto('/app/sharing');
  await page.getByRole('button', { name: 'Review' }).click();
  const review = page.getByRole('dialog');
  await review.getByLabel('Location').uncheck();
  await review.getByLabel('Verification status').uncheck();
  await review.getByRole('button', { name: 'Approve selected fields' }).click();
  await expect(page.getByText(/Active · \d+d left/)).toBeVisible();

  await signIn(page, 'sana');
  await page.goto('/app/sharing');
  await page.getByRole('button', { name: 'View shared data' }).first().click();
  const shared = page.locator('dl').last();
  await expect(shared.getByText('Total CTC')).toBeVisible();
  await expect(shared.getByText('Job title')).toBeVisible();
  await expect(shared.getByText('Location')).toHaveCount(0);
  await expect(shared.getByText('Verification status')).toHaveCount(0);
});

test('Scenario 5: after revocation the backend denies further access', async ({ page }) => {
  await signIn(page, 'aarav');
  await page.goto('/app/sharing');
  await page.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByText('Revoked').first()).toBeVisible();

  await signIn(page, 'sana');
  await page.goto('/app/sharing');
  await page.getByRole('button', { name: 'View shared data' }).first().click();
  await expect(page.getByText('The candidate revoked this permission. Access is denied.')).toBeVisible();

  await signIn(page, 'aarav');
  await page.goto('/app/sharing');
  await expect(page.getByText('Denied revoked')).toBeVisible();
});

test('Scenario 6 & 7: moderator investigates, records a reasoned decision and publishes to the registry', async ({ page }) => {
  await signIn(page, 'anita');
  await page.goto('/app/admin/cases');
  await page.getByText('Offer demanding an onboarding deposit').first().locator('xpath=ancestor::tr').getByRole('link').click();
  await page.getByRole('button', { name: 'Assign to me' }).click();
  await expect(page.getByText('Under review').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'evidence-recruiter-chat.png' })).toBeVisible();

  await page.getByRole('button', { name: 'Change status' }).click();
  const decision = page.getByRole('dialog');
  await decision.getByLabel('New status').selectOption('substantiated');
  await decision.getByLabel(/Reason/).fill('The domain is not owned by the verified company and the recruiter demanded a deposit (chat evidence).');
  await decision.getByRole('button', { name: 'Update status' }).click();
  await expect(page.getByText('Substantiated').first()).toBeVisible();

  await page.getByRole('button', { name: 'Publish to registry' }).click();
  const publish = page.getByRole('dialog');
  await publish.getByLabel('Public entity reference').fill('northwindlabs-careers.example');
  await publish.getByLabel('Finding summary').fill('Offer letters from this domain impersonate Northwind Labs and demand onboarding deposits from candidates.');
  await publish.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByRole('link', { name: 'View public entry' })).toBeVisible();

  await page.goto('/registry?q=northwindlabs-careers');
  await page.getByRole('link', { name: 'northwindlabs-careers.example' }).click();
  await expect(page.getByText('Substantiated finding')).toBeVisible();
  await expect(page.getByText(/evidence-sha256:/)).toBeVisible();
  await expect(page.getByText('None', { exact: true })).toBeVisible();
});
