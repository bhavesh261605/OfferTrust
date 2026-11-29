'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { extractionCorrectionSchema, verificationRequestSchema } from '@/lib/validation/schemas';
import { correctExtraction, requestVerification } from '@/server/actions/offers';
import { importCompensationFromOffer } from '@/server/actions/consent';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Checkbox, Field } from '../ui/field';
import { Input, Select, Textarea } from '../ui/primitives';
import { applyActionError } from '../forms/form-helpers';

/** Polls processing status while OCR/analysis runs, then refreshes the server-rendered page. */
export function ProcessingPoller({ documentId }: { documentId: string }) {
  const router = useRouter();
  const refreshed = useRef(false);
  const { data } = useQuery({
    queryKey: ['document-status', documentId],
    queryFn: async () => {
      const response = await fetch(`/api/documents/${documentId}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('status');
      return response.json() as Promise<{ processing_status: string }>;
    },
    refetchInterval: (query) => (['completed', 'failed'].includes(query.state.data?.processing_status ?? '') ? false : 2000),
  });
  useEffect(() => {
    if (!refreshed.current && data && ['completed', 'failed'].includes(data.processing_status)) {
      refreshed.current = true;
      router.refresh();
    }
  }, [data, router]);
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-slate-700">
      <Loader2 className="size-4 animate-spin text-navy-600" aria-hidden="true" />
      Extracting text and analysing the document…
    </p>
  );
}

type CorrectionValues = z.input<typeof extractionCorrectionSchema>;
type CorrectionOutput = z.output<typeof extractionCorrectionSchema>;

const CORRECTION_FIELDS: { name: keyof CorrectionValues; label: string; type?: string; inputMode?: 'numeric' }[] = [
  { name: 'candidate_name', label: 'Candidate name' },
  { name: 'company_name', label: 'Company name' },
  { name: 'job_title', label: 'Job title' },
  { name: 'department', label: 'Department' },
  { name: 'currency', label: 'Currency (ISO code)' },
  { name: 'annual_ctc', label: 'Annual CTC', inputMode: 'numeric' },
  { name: 'fixed_compensation', label: 'Fixed compensation', inputMode: 'numeric' },
  { name: 'variable_compensation', label: 'Variable compensation', inputMode: 'numeric' },
  { name: 'bonus', label: 'Bonus', inputMode: 'numeric' },
  { name: 'issue_date', label: 'Offer issue date', type: 'date' },
  { name: 'joining_date', label: 'Joining date', type: 'date' },
  { name: 'offer_reference', label: 'Offer reference' },
  { name: 'signatory', label: 'Authorised signatory' },
  { name: 'issuer_email', label: 'Issuer email', type: 'email' },
];

export function CorrectionForm({ documentId, current }: { documentId: string; current: Record<string, string | number | null> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const defaults = Object.fromEntries(CORRECTION_FIELDS.map(({ name }) => [name, current[name] == null ? '' : String(current[name])])) as CorrectionValues;
  const form = useForm<CorrectionValues, unknown, CorrectionOutput>({ resolver: zodResolver(extractionCorrectionSchema), defaultValues: defaults });

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await correctExtraction(documentId, form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success(`Saved as version ${result.data.version}. The analysis was re-run.`);
      setOpen(false);
      router.refresh();
    }),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title="Correct extracted details"
      description="Corrections are saved as a new version; earlier versions remain in the history. Large changes to key values are noted by the analysis."
      trigger={<Button variant="secondary" size="sm">Correct details</Button>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {CORRECTION_FIELDS.map(({ name, label, type, inputMode }) => (
            <Field key={name} label={label} error={form.formState.errors[name]?.message}>
              <Input type={type ?? 'text'} inputMode={inputMode} {...form.register(name)} />
            </Field>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" loading={pending}>Save correction</Button>
        </div>
      </form>
    </Dialog>
  );
}

type RequestValues = z.input<typeof verificationRequestSchema>;
type RequestOutput = z.output<typeof verificationRequestSchema>;

export function RequestVerificationForm({ documentId, companies, suggestedCompanyId }: {
  documentId: string;
  companies: { id: string; name: string; email_domain: string }[];
  suggestedCompanyId: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<RequestValues, unknown, RequestOutput>({
    resolver: zodResolver(verificationRequestSchema),
    defaultValues: { documentId, companyId: suggestedCompanyId ?? companies[0]?.id ?? '', message: '', shareCompensation: false },
  });

  // Raw input is sent; the server re-validates with the same schema.
  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await requestVerification(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success('Confirmation requested. The company has been notified.');
      setOpen(false);
      router.refresh();
    }),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen} title="Request company confirmation"
      description="Only an authorised representative of a verified company can confirm an offer. You choose what they see."
      trigger={<Button size="sm">Request verification</Button>}>
      {companies.length === 0 ? (
        <p className="text-sm text-slate-600">No verified companies are available yet.</p>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Field label="Issuing company" error={form.formState.errors.companyId?.message} required>
            <Select {...form.register('companyId')}>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.name} ({company.email_domain})</option>)}
            </Select>
          </Field>
          <Field label="Message to the company (optional)" error={form.formState.errors.message?.message}>
            <Textarea maxLength={1000} {...form.register('message')} />
          </Field>
          <Checkbox label="Share the compensation figures from this offer with the company for confirmation"
            description="If unchecked, the company sees identity, position, dates and reference only." {...form.register('shareCompensation')} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={pending}>Send request</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function ImportCompensationButton({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button variant="secondary" size="sm" loading={pending} onClick={() =>
      startTransition(async () => {
        const result = await importCompensationFromOffer(documentId);
        if (!result.ok) {
          toast.error(result.error.message);
          return;
        }
        toast.success('Compensation record created from this offer.');
        router.push('/app/compensation');
      })}>
      Add to compensation records
    </Button>
  );
}
