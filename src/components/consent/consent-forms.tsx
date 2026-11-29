'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, Lock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { COMPENSATION_FIELDS, fieldLabel, type CompensationField } from '@/lib/domain/consent';
import { formatDateTime, formatMoney } from '@/lib/format';
import { compensationRecordSchema, consentRequestSchema } from '@/lib/validation/schemas';
import { createConsentRequest, respondToConsentRequest, saveCompensationRecord, viewSharedCompensation, type SharedCompensationResult } from '@/server/actions/consent';
import { applyActionError } from '../forms/form-helpers';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Checkbox, CheckboxGroup, Field } from '../ui/field';
import { Alert, DetailList, Input, Select, Textarea } from '../ui/primitives';

type RecordInput = z.input<typeof compensationRecordSchema>;

export function CompensationRecordForm({ record, documents }: {
  record?: { id: string } & Partial<Record<keyof RecordInput, string | null>>;
  documents: { id: string; original_filename: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<RecordInput, unknown, z.output<typeof compensationRecordSchema>>({
    resolver: zodResolver(compensationRecordSchema),
    defaultValues: {
      label: record?.label ?? '', companyName: record?.companyName ?? '', jobTitle: record?.jobTitle ?? '', location: record?.location ?? '',
      currency: record?.currency ?? 'INR', totalCtc: record?.totalCtc ?? '', fixedCompensation: record?.fixedCompensation ?? '',
      variableCompensation: record?.variableCompensation ?? '', joiningBonus: record?.joiningBonus ?? '', annualBonus: record?.annualBonus ?? '',
      documentId: record?.documentId ?? '',
    },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await saveCompensationRecord(form.getValues(), record?.id);
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success(record ? 'Record updated.' : 'Record created. It stays private until you share it.');
      setOpen(false);
      router.refresh();
    }),
  );

  const money: [keyof RecordInput, string][] = [
    ['totalCtc', 'Total CTC'], ['fixedCompensation', 'Fixed compensation'], ['variableCompensation', 'Variable compensation'],
    ['joiningBonus', 'Joining bonus'], ['annualBonus', 'Annual bonus'],
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title={record ? 'Edit compensation record' : 'New compensation record'}
      description="Private by default. Nobody can see these figures unless you approve a specific request."
      trigger={<Button size="sm" variant={record ? 'secondary' : 'primary'}>{record ? 'Edit' : 'Add record'}</Button>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Label" error={errors.label?.message} required><Input {...form.register('label')} placeholder="e.g. Northwind offer 2026" /></Field>
          <Field label="Company" error={errors.companyName?.message} required><Input {...form.register('companyName')} /></Field>
          <Field label="Job title" error={errors.jobTitle?.message} required><Input {...form.register('jobTitle')} /></Field>
          <Field label="Location" error={errors.location?.message}><Input {...form.register('location')} /></Field>
          <Field label="Currency" error={errors.currency?.message} required><Input maxLength={3} {...form.register('currency')} /></Field>
          <Field label="Linked offer (optional)" error={errors.documentId?.message}>
            <Select {...form.register('documentId')}>
              <option value="">Not linked</option>
              {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.original_filename}</option>)}
            </Select>
          </Field>
          {money.map(([name, label]) => (
            <Field key={name} label={label} error={errors[name]?.message} hint="Whole number, no separators">
              <Input inputMode="decimal" {...form.register(name)} />
            </Field>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" loading={pending}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}

type ConsentRequestInput = z.input<typeof consentRequestSchema>;

export function ConsentRequestForm({ companies }: { companies: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<ConsentRequestInput>({
    resolver: zodResolver(consentRequestSchema),
    defaultValues: { companyId: companies[0]?.id ?? '', candidateEmail: '', fields: ['total_ctc', 'job_title', 'verification_status'], purpose: '', durationDays: 7 },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await createConsentRequest(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success('Request sent. The candidate decides which fields to share.');
      setOpen(false);
      form.reset();
      router.refresh();
    }),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title="Request compensation access"
      description="The candidate sees your name, company and purpose, chooses fields and duration, and can revoke access at any time."
      trigger={<Button size="sm" disabled={companies.length === 0}>New access request</Button>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Requesting on behalf of" error={errors.companyId?.message} required>
            <Select {...form.register('companyId')}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label="Candidate email" error={errors.candidateEmail?.message} required><Input type="email" {...form.register('candidateEmail')} /></Field>
        </div>
        <CheckboxGroup legend="Fields requested" error={errors.fields?.message} hint="Request only what your purpose requires.">
          {COMPENSATION_FIELDS.map(({ field, label }) => <Checkbox key={field} label={label} value={field} {...form.register('fields')} />)}
        </CheckboxGroup>
        <Field label="Purpose" error={errors.purpose?.message} hint="Shown to the candidate. 10–500 characters." required>
          <Textarea {...form.register('purpose')} placeholder="e.g. Validate the competing offer you shared during salary negotiation for the Senior Engineer role." />
        </Field>
        <Field label="Access duration (days)" error={errors.durationDays?.message} hint="Between 1 and 90 days. The candidate may choose less." required>
          <Input type="number" min={1} max={90} {...form.register('durationDays', { valueAsNumber: true })} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" loading={pending}>Send request</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ConsentResponseForm({ request, records }: {
  request: { id: string; hrName: string; companyName: string; purpose: string; requestedFields: CompensationField[]; durationDays: number };
  records: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<CompensationField[]>(request.requestedFields);
  const [days, setDays] = useState(request.durationDays);
  const [recordId, setRecordId] = useState(records[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = (field: CompensationField, checked: boolean) =>
    setFields((current) => (checked ? [...current, field] : current.filter((value) => value !== field)));

  const submit = (approve: boolean) =>
    startTransition(async () => {
      setError(null);
      if (approve && fields.length === 0) {
        setError('Select at least one field to share.');
        return;
      }
      const result = await respondToConsentRequest(approve
        ? { approve: true, requestId: request.id, fields, durationDays: days, compensationRecordId: recordId }
        : { approve: false, requestId: request.id });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      toast.success(approve ? `Shared ${fields.length} field(s) for ${days} day(s).` : 'Request declined.');
      setOpen(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title="Review access request"
      description="Choose exactly what to share. Fields you do not select remain private."
      trigger={<Button size="sm">Review</Button>}>
      <div className="space-y-5">
        <DetailList items={[
          { label: 'Requested by', value: request.hrName },
          { label: 'Company', value: request.companyName },
          { label: 'Purpose', value: request.purpose },
          { label: 'Requested duration', value: `${request.durationDays} day(s)` },
        ]} />
        {records.length === 0 ? (
          <Alert tone="warning" title="Create a compensation record first">Add a record on the Compensation page before approving. You can still decline.</Alert>
        ) : (
          <>
            <div className="space-y-1.5">
              <label htmlFor="consent-record" className="block text-sm font-medium text-slate-800">Record to share from</label>
              <Select id="consent-record" value={recordId} onChange={(event) => setRecordId(event.target.value)}>
                {records.map((record) => <option key={record.id} value={record.id}>{record.label}</option>)}
              </Select>
            </div>
            <CheckboxGroup legend="Fields to share">
              {request.requestedFields.map((field) => (
                <Checkbox key={field} label={fieldLabel(field)} checked={fields.includes(field)} onChange={(event) => toggle(field, event.target.checked)} />
              ))}
            </CheckboxGroup>
            <div className="space-y-1.5">
              <label htmlFor="consent-days" className="block text-sm font-medium text-slate-800">Share for (days)</label>
              <Input id="consent-days" type="number" min={1} max={request.durationDays} value={days} aria-describedby="consent-days-hint"
                onChange={(event) => setDays(Math.min(request.durationDays, Math.max(1, Number(event.target.value) || 1)))} />
              <p id="consent-days-hint" className="text-xs text-slate-600">Access ends automatically after this period. You can revoke earlier.</p>
            </div>
          </>
        )}
        {error ? <p role="alert" className="text-sm font-medium text-red-700">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="danger" loading={pending} onClick={() => submit(false)}>Decline</Button>
          <Button variant="success" loading={pending} disabled={records.length === 0} onClick={() => submit(true)}>Approve selected fields</Button>
        </div>
      </div>
    </Dialog>
  );
}

const DENIAL_MESSAGES: Record<string, string> = {
  revoked: 'The candidate revoked this permission. Access is denied.',
  expired: 'This permission has expired. Access is denied.',
  not_found: 'You are not authorised to view this information.',
};

/** HR view of shared compensation. Every click is authorised and logged by the database. */
export function SharedDataViewer({ permissionId }: { permissionId: string }) {
  const [data, setData] = useState<SharedCompensationResult | null>(null);
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await viewSharedCompensation(permissionId);
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    },
    onSuccess: setData,
    onError: (error) => toast.error(error.message),
  });

  return (
    <div className="space-y-3">
      <Button size="sm" variant="secondary" loading={mutation.isPending} onClick={() => mutation.mutate()}>
        <Eye aria-hidden="true" />View shared data
      </Button>
      <div aria-live="polite">
        {data?.status === 'denied' ? (
          <Alert tone="danger" title="Access denied"><span className="flex items-center gap-2"><Lock className="size-4" aria-hidden="true" />{DENIAL_MESSAGES[data.reason]}</span></Alert>
        ) : null}
        {data?.status === 'granted' ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50/50 p-4">
            <p className="mb-3 text-xs text-slate-600">Shared by {data.candidateName} · available until {formatDateTime(data.expiresAt)} · this view was logged</p>
            <DetailList items={Object.entries(data.fields).map(([field, value]) => {
              const meta = COMPENSATION_FIELDS.find((entry) => entry.field === field);
              return { label: meta?.label ?? field, value: meta?.monetary ? formatMoney(value == null ? null : Number(value), data.currency) : String(value ?? '—') };
            })} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
