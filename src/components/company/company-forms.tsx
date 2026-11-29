'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { ACCEPT_ATTRIBUTE, precheckFile } from '@/lib/domain/files';
import { humanize } from '@/lib/format';
import { companyRegistrationSchema, confirmationResponseSchema, offerReferenceSchema, referenceCheckSchema } from '@/lib/validation/schemas';
import { createReferenceCheck, issueOfferReference, registerCompany, respondToVerificationRequest, updateCompany } from '@/server/actions/company';
import { applyActionError } from '../forms/form-helpers';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Checkbox, CheckboxGroup, Field } from '../ui/field';
import { Alert, Input, Select, Textarea } from '../ui/primitives';

type CompanyInput = z.input<typeof companyRegistrationSchema>;

const COMPANY_FIELDS: { name: keyof CompanyInput; label: string; hint?: string; required?: boolean }[] = [
  { name: 'name', label: 'Company name', required: true },
  { name: 'legalName', label: 'Registered legal name' },
  { name: 'emailDomain', label: 'Official email domain', hint: 'Offers issued from other domains will be flagged once verified.', required: true },
  { name: 'website', label: 'Website', hint: 'https:// address' },
  { name: 'registrationNumber', label: 'Registration number (e.g. CIN)' },
  { name: 'industry', label: 'Industry' },
  { name: 'headquarters', label: 'Headquarters' },
];

export function CompanyForm({ company }: { company?: { id: string } & Partial<Record<keyof CompanyInput, string>> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<CompanyInput, unknown, z.output<typeof companyRegistrationSchema>>({
    resolver: zodResolver(companyRegistrationSchema),
    defaultValues: Object.fromEntries(COMPANY_FIELDS.map(({ name }) => [name, company?.[name] ?? ''])) as CompanyInput,
  });

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const values = form.getValues();
      const result = company ? await updateCompany({ ...values, companyId: company.id }) : await registerCompany(values);
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success(company ? 'Company details saved.' : 'Company registered. Submit verification documents next.');
      router.refresh();
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {COMPANY_FIELDS.map(({ name, label, hint, required }) => (
          <Field key={name} label={label} hint={hint} required={required} error={form.formState.errors[name]?.message}>
            <Input {...form.register(name)} disabled={Boolean(company) && name === 'emailDomain'} />
          </Field>
        ))}
      </div>
      <Button type="submit" loading={pending}>{company ? 'Save changes' : 'Register company'}</Button>
    </form>
  );
}

export function CompanyVerificationForm({ companyId }: { companyId: string }) {
  const router = useRouter();
  const id = useId();
  const [statement, setStatement] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (statement.trim().length < 20) {
      setError('Describe your company and your authority in at least 20 characters.');
      return;
    }
    const problem = file ? precheckFile(file) : null;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.append('statement', statement);
    if (file) body.append('file', file);
    try {
      const response = await fetch(`/api/companies/${companyId}/verification`, { method: 'POST', body });
      const payload = (await response.json()) as { error?: { message: string } };
      if (!response.ok) {
        setError(payload.error?.message ?? 'Submission failed.');
        return;
      }
      toast.success('Verification submitted. A moderator will review it.');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-statement`} className="block text-sm font-medium text-slate-800">Statement<span className="text-red-700" aria-hidden="true">*</span></label>
        <Textarea id={`${id}-statement`} value={statement} onChange={(event) => setStatement(event.target.value)} maxLength={2000} required
          placeholder="Who you are, your role at the company, and how moderators can verify the company and your authority." />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-file`} className="block text-sm font-medium text-slate-800">Supporting document (optional)</label>
        <input id={`${id}-file`} type="file" accept={ACCEPT_ATTRIBUTE} onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium" aria-describedby={`${id}-hint`} />
        <p id={`${id}-hint`} className="text-xs text-slate-600">e.g. certificate of incorporation. Stored privately; visible to your admins and moderators only.</p>
      </div>
      {error ? <p role="alert" className="text-sm font-medium text-red-700">{error}</p> : null}
      <Button type="submit" loading={busy}>Submit for verification</Button>
    </form>
  );
}

type ReferenceInput = z.input<typeof offerReferenceSchema>;

export function OfferReferenceForm({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<ReferenceInput, unknown, z.output<typeof offerReferenceSchema>>({
    resolver: zodResolver(offerReferenceSchema),
    defaultValues: { companyId, candidateName: '', candidateEmail: '', jobTitle: '', department: '', issueDate: '', annualCtc: '', currency: 'INR' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await issueOfferReference(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      setIssued(result.data.referenceCode);
      form.reset({ ...form.getValues(), candidateName: '', candidateEmail: '' });
      router.refresh();
    }),
  );

  return (
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); if (!value) setIssued(null); }} size="lg" title="Issue an offer reference"
      description="Print the reference on the offer letter. OfferTrust uses it to recognise genuine offers and flag unknown ones."
      trigger={<Button size="sm">Issue reference</Button>}>
      {issued ? (
        <div className="space-y-4">
          <Alert tone="success" title="Reference issued" live>Add <span className="font-mono font-semibold">{issued}</span> to the offer letter.</Alert>
          <Button variant="secondary" onClick={() => setIssued(null)}>Issue another</Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Candidate name" error={errors.candidateName?.message} required><Input {...form.register('candidateName')} /></Field>
            <Field label="Candidate email" error={errors.candidateEmail?.message} required><Input type="email" {...form.register('candidateEmail')} /></Field>
            <Field label="Job title" error={errors.jobTitle?.message} required><Input {...form.register('jobTitle')} /></Field>
            <Field label="Department" error={errors.department?.message}><Input {...form.register('department')} /></Field>
            <Field label="Issue date" error={errors.issueDate?.message} required><Input type="date" {...form.register('issueDate')} /></Field>
            <Field label="Annual CTC (optional)" error={errors.annualCtc?.message} hint="Enables compensation checks"><Input inputMode="decimal" {...form.register('annualCtc')} /></Field>
            <Field label="Currency" error={errors.currency?.message} required><Input maxLength={3} {...form.register('currency')} /></Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={pending}>Issue reference</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

const CONFIRMABLE = ['candidate_identity', 'position', 'offer_reference', 'issue_date', 'compensation'] as const;

export function ConfirmationResponseForm({ requestId, compensationShared }: { requestId: string; compensationShared: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [code, setCode] = useState<string | null>(null);
  const form = useForm<z.input<typeof confirmationResponseSchema>, unknown, z.output<typeof confirmationResponseSchema>>({
    resolver: zodResolver(confirmationResponseSchema),
    defaultValues: { requestId, decision: 'confirm', confirmedFields: ['candidate_identity', 'position'], notes: '' },
  });
  const decision = useWatch({ control: form.control, name: 'decision' });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await respondToVerificationRequest(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success(decision === 'confirm' ? 'Offer confirmed.' : 'Dispute recorded.');
      setCode(result.data.confirmationCode);
      router.refresh();
    }),
  );

  if (code) return <Alert tone="success" title="Confirmation recorded" live>Confirmation code <span className="font-mono font-semibold">{code}</span> was issued to the requester.</Alert>;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <fieldset>
        <legend className="text-sm font-medium text-slate-800">Your response</legend>
        <div className="mt-2 flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm"><input type="radio" value="confirm" className="accent-emerald-700" {...form.register('decision')} />Confirm — we issued this offer</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" value="dispute" className="accent-red-700" {...form.register('decision')} />Dispute — details are inconsistent or not ours</label>
        </div>
      </fieldset>
      {decision === 'confirm' ? (
        <CheckboxGroup legend="Details you confirm" error={errors.confirmedFields?.message} hint="Candidate identity and position are required.">
          {CONFIRMABLE.filter((field) => field !== 'compensation' || compensationShared).map((field) => (
            <Checkbox key={field} value={field} label={humanize(field)} {...form.register('confirmedFields')} />
          ))}
        </CheckboxGroup>
      ) : null}
      <Field label={decision === 'dispute' ? 'What is inconsistent?' : 'Notes (optional)'} error={errors.notes?.message} required={decision === 'dispute'}>
        <Textarea maxLength={1000} {...form.register('notes')} />
      </Field>
      <Button type="submit" variant={decision === 'confirm' ? 'success' : 'danger'} loading={pending}>
        {decision === 'confirm' ? 'Confirm offer' : 'Record dispute'}
      </Button>
    </form>
  );
}

type ReferenceCheckInput = z.input<typeof referenceCheckSchema>;

export function ReferenceCheckForm({ companies }: { companies: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<ReferenceCheckInput, unknown, z.output<typeof referenceCheckSchema>>({
    resolver: zodResolver(referenceCheckSchema),
    defaultValues: { companyId: companies[0]?.id ?? '', offerReference: '', candidateEmail: '', candidateName: '', jobTitle: '', message: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await createReferenceCheck(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success('Reference check sent to the issuing company.');
      setOpen(false);
      form.reset();
      router.refresh();
    }),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title="Request offer verification"
      description="Ask the issuing company to confirm an offer a candidate presented to you, using the reference printed on the letter."
      trigger={<Button size="sm">New reference check</Button>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Issuing company" error={errors.companyId?.message} required>
            <Select {...form.register('companyId')}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label="Offer reference" error={errors.offerReference?.message} required><Input className="uppercase" {...form.register('offerReference')} /></Field>
          <Field label="Candidate email" error={errors.candidateEmail?.message} required><Input type="email" {...form.register('candidateEmail')} /></Field>
          <Field label="Candidate name" error={errors.candidateName?.message}><Input {...form.register('candidateName')} /></Field>
          <Field label="Job title" error={errors.jobTitle?.message}><Input {...form.register('jobTitle')} /></Field>
        </div>
        <Field label="Message (optional)" error={errors.message?.message}><Textarea maxLength={1000} {...form.register('message')} /></Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" loading={pending}>Send</Button>
        </div>
      </form>
    </Dialog>
  );
}
