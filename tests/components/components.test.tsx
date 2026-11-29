// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }), usePathname: () => '/app' }));

const respondToConsentRequest = vi.fn();
vi.mock('@/server/actions/consent', () => ({
  respondToConsentRequest: (...args: unknown[]) => respondToConsentRequest(...args),
  createConsentRequest: vi.fn(),
  saveCompensationRecord: vi.fn(),
  viewSharedCompensation: vi.fn(),
  importCompensationFromOffer: vi.fn(),
}));
const signIn = vi.fn();
vi.mock('@/server/actions/auth', () => ({ signIn: (...args: unknown[]) => signIn(...args), signUp: vi.fn(), requestPasswordReset: vi.fn(), updatePassword: vi.fn(), signOut: vi.fn() }));

import { ConsentResponseForm } from '@/components/consent/consent-forms';
import { SignInForm } from '@/components/forms/auth-forms';
import { FindingsList } from '@/components/offers/offer-detail';
import { OfferUploader } from '@/components/offers/offer-uploader';
import { CaseStatusBadge, RiskBadge, VerificationBadge } from '@/components/status';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/primitives';

async function expectNoAxeViolations(container: HTMLElement): Promise<void> {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Field', () => {
  it('wires label, hint and error to the control for assistive technology', () => {
    render(<Field label="Email" hint="Your work email" error="Enter a valid email address" required><Input /></Field>);
    const input = screen.getByLabelText(/Email/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAccessibleDescription('Your work email Enter a valid email address');
  });
});

describe('status badges', () => {
  it('convey status in text, not colour alone', () => {
    render(<><VerificationBadge status="verified" /><RiskBadge level="high" score={70} /><CaseStatusBadge status="additional_evidence_required" /></>);
    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.getByText('High risk · 70')).toBeInTheDocument();
    expect(screen.getByText('Evidence requested')).toBeInTheDocument();
  });
});

describe('SignInForm', () => {
  it('validates input client-side before calling the server', async () => {
    const user = userEvent.setup();
    const { container } = render(<SignInForm />);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
    await expectNoAxeViolations(container);
  });

  it('shows the server error in an alert', async () => {
    signIn.mockResolvedValue({ ok: false, error: { code: 'unauthenticated', message: 'Invalid email or password.' } });
    const user = userEvent.setup();
    render(<SignInForm />);
    await user.type(screen.getByLabelText(/Email/), 'aarav@example.test');
    await user.type(screen.getByLabelText(/Password/), 'wrong-password-1');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
    expect(signIn).toHaveBeenCalledWith({ email: 'aarav@example.test', password: 'wrong-password-1' });
  });
});

describe('ConsentResponseForm', () => {
  const request = {
    id: '11111111-1111-4111-8111-111111111111', hrName: 'Sana Qureshi', companyName: 'Fabrikam Systems', purpose: 'Validate a competing offer',
    requestedFields: ['total_ctc', 'job_title', 'location'] as ('total_ctc' | 'job_title' | 'location')[], durationDays: 7,
  };

  it('approves only the fields the candidate keeps selected', async () => {
    respondToConsentRequest.mockResolvedValue({ ok: true, data: { permissionId: 'p1' } });
    const user = userEvent.setup();
    render(<ConsentResponseForm request={request} records={[{ id: '22222222-2222-4222-8222-222222222222', label: 'Northwind offer' }]} />);
    await user.click(screen.getByRole('button', { name: 'Review' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Sana Qureshi')).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Location'));
    const days = within(dialog).getByLabelText('Share for (days)');
    await user.clear(days);
    await user.type(days, '30');
    await user.click(within(dialog).getByRole('button', { name: 'Approve selected fields' }));
    await waitFor(() => expect(respondToConsentRequest).toHaveBeenCalledTimes(1));
    expect(respondToConsentRequest).toHaveBeenCalledWith({
      approve: true, requestId: request.id, fields: ['total_ctc', 'job_title'], durationDays: 7,
      compensationRecordId: '22222222-2222-4222-8222-222222222222',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('requires at least one field and allows declining', async () => {
    respondToConsentRequest.mockResolvedValue({ ok: true, data: { permissionId: null } });
    const user = userEvent.setup();
    render(<ConsentResponseForm request={{ ...request, requestedFields: ['total_ctc'] }} records={[{ id: '22222222-2222-4222-8222-222222222222', label: 'Offer' }]} />);
    await user.click(screen.getByRole('button', { name: 'Review' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText('Total CTC'));
    await user.click(within(dialog).getByRole('button', { name: 'Approve selected fields' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Select at least one field');
    expect(respondToConsentRequest).not.toHaveBeenCalled();
    await expectNoAxeViolations(dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(respondToConsentRequest).toHaveBeenCalledWith({ approve: false, requestId: request.id }));
  });

  it('cannot approve without a compensation record', async () => {
    const user = userEvent.setup();
    render(<ConsentResponseForm request={request} records={[]} />);
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByRole('button', { name: 'Approve selected fields' })).toBeDisabled();
  });
});

describe('OfferUploader', () => {
  it('rejects unsupported files with an accessible error before uploading', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const user = userEvent.setup({ applyAccept: false });
    render(<OfferUploader />);
    await user.upload(screen.getByLabelText(/Choose an offer letter/), new File(['x'], 'offer.gif', { type: 'image/gif' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Only PDF, PNG and JPEG files are accepted.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uploads a valid file and opens the document page', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      documentId: 'doc-1', sha256: 'a'.repeat(64), sameAccountDuplicateOf: null, crossAccountMatches: 0,
    }), { status: 201 }));
    const user = userEvent.setup();
    render(<OfferUploader />);
    await user.upload(screen.getByLabelText(/Choose an offer letter/), new File(['%PDF-1.7'], 'offer.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: 'Upload and analyse' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/app/offers/doc-1'));
    expect(fetchSpy).toHaveBeenCalledWith('/api/documents', expect.objectContaining({ method: 'POST' }));
  });
});

describe('FindingsList', () => {
  it('explains each finding with rule, severity, evidence and next step', async () => {
    const { container } = render(<FindingsList findings={[{
      ruleId: 'CMP-001', category: 'compensation', severity: 'high', title: 'Fixed pay exceeds total CTC',
      description: 'Fixed pay (21,00,000) is greater than the stated CTC (18,00,000).', evidence: 'extraction:v1:fixed_compensation',
      recommendation: 'Verify the compensation table with the issuing company.', detectedAt: '2026-11-29T10:00:00Z',
    }]} />);
    expect(screen.getByText('CMP-001')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText(/extraction:v1:fixed_compensation/)).toBeInTheDocument();
    expect(screen.getByText(/Verify the compensation table/)).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('never presents an empty result as proof of authenticity', () => {
    render(<FindingsList findings={[]} />);
    expect(screen.getByText(/not proof of authenticity/)).toBeInTheDocument();
  });
});
