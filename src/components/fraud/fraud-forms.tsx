'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { ACCEPT_ATTRIBUTE, precheckFile } from '@/lib/domain/files';
import { FRAUD_CATEGORY_LABELS, FRAUD_ENTITY_LABELS } from '@/lib/domain/fraud-workflow';
import { fraudReportSchema, registryPublishSchema } from '@/lib/validation/schemas';
import { correctRegistryEntry, decideAppeal, publishRegistryEntry, submitFraudReport } from '@/server/actions/fraud';
import { applyActionError } from '../forms/form-helpers';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Checkbox, CheckboxGroup, Field } from '../ui/field';
import { Alert, Input, Select, Textarea } from '../ui/primitives';

type ReportInput = z.input<typeof fraudReportSchema>;

export function FraudReportForm({ documents, companies, defaults }: {
  documents: { id: string; original_filename: string }[];
  companies: { id: string; name: string }[];
  defaults: Partial<ReportInput>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<ReportInput, unknown, z.output<typeof fraudReportSchema>>({
    resolver: zodResolver(fraudReportSchema),
    defaultValues: {
      entityType: 'offer_document', entityReference: '', category: 'fake_offer_letter', title: '', description: '',
      relatedDocumentId: '', relatedCompanyId: '', ...defaults,
    },
  });
  const { errors } = form.formState;
  const entityType = useWatch({ control: form.control, name: 'entityType' });

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await submitFraudReport(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success(`Report ${result.data.caseNumber} submitted. Add supporting evidence next.`);
      router.push(`/app/reports/${result.data.id}`);
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <Alert tone="info">Reports are treated as unverified allegations until a moderator investigation substantiates them. Nothing is published automatically.</Alert>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What are you reporting?" error={errors.entityType?.message} required>
          <Select {...form.register('entityType')}>
            {Object.entries(FRAUD_ENTITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Category" error={errors.category?.message} required>
          <Select {...form.register('category')}>
            {Object.entries(FRAUD_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        {entityType === 'offer_document' ? (
          <Field label="Offer document" error={errors.relatedDocumentId?.message} hint="Only documents you uploaded can be attached." required>
            <Select {...form.register('relatedDocumentId')}>
              <option value="">Select a document</option>
              {documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.original_filename}</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Company concerned (optional)" error={errors.relatedCompanyId?.message} hint="The company is invited to respond once a moderator starts reviewing.">
          <Select {...form.register('relatedCompanyId')}>
            <option value="">None / not registered</option>
            {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="Entity reference" error={errors.entityReference?.message} hint="e.g. the website, email domain or recruiter alias involved." required>
        <Input {...form.register('entityReference')} />
      </Field>
      <Field label="Title" error={errors.title?.message} required><Input {...form.register('title')} /></Field>
      <Field label="What happened?" error={errors.description?.message} hint="Facts only: dates, messages, amounts requested. 20–5000 characters." required>
        <Textarea rows={6} {...form.register('description')} />
      </Field>
      <Button type="submit" loading={pending}>Submit report</Button>
    </form>
  );
}

/** Secure evidence upload to a case (validated, fingerprinted and stored privately on the server). */
export function EvidenceUploader({ reportId }: { reportId: string }) {
  const router = useRouter();
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = file ? precheckFile(file) : 'Choose a file to upload.';
    if (problem || !file) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.append('file', file);
    body.append('description', description);
    try {
      const response = await fetch(`/api/cases/${reportId}/evidence`, { method: 'POST', body });
      const payload = (await response.json()) as { sha256?: string; error?: { message: string } };
      if (!response.ok) {
        setError(payload.error?.message ?? 'Upload failed.');
        return;
      }
      toast.success(`Evidence uploaded (SHA-256 ${payload.sha256?.slice(0, 12)}…).`);
      setFile(null);
      setDescription('');
      router.refresh();
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={`${id}-file`} className="block text-sm font-medium text-slate-800">Evidence file</label>
        <input id={`${id}-file`} type="file" accept={ACCEPT_ATTRIBUTE} onChange={(event) => { const f = event.target.files?.[0] ?? null; setFile(f); setError(f ? precheckFile(f) : null); }}
          aria-describedby={`${id}-hint`} className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium" />
        <p id={`${id}-hint`} className="text-xs text-slate-600">PDF, PNG or JPEG up to 10 MB. Visible only to you and moderators.</p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-desc`} className="block text-sm font-medium text-slate-800">Description (optional)</label>
        <Input id={`${id}-desc`} value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} />
      </div>
      {error ? <p role="alert" className="text-sm font-medium text-red-700">{error}</p> : null}
      <Button type="submit" size="sm" variant="secondary" loading={busy}><Upload aria-hidden="true" />Upload evidence</Button>
    </form>
  );
}

type PublishInput = z.input<typeof registryPublishSchema>;

export function PublishRegistryForm({ reportId, evidence, defaultReference }: {
  reportId: string;
  evidence: { id: string; original_filename: string; sha256: string }[];
  defaultReference: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const form = useForm<PublishInput, unknown, z.output<typeof registryPublishSchema>>({
    resolver: zodResolver(registryPublishSchema),
    defaultValues: { reportId, publicEntityReference: defaultReference, findingSummary: '', evidenceIds: evidence.map((item) => item.id) },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(() =>
    startTransition(async () => {
      const result = await publishRegistryEntry(form.getValues());
      if (!result.ok) {
        applyActionError(form, result.error);
        return;
      }
      toast.success('Published to the verified fraud registry.');
      setOpen(false);
      router.refresh();
    }),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title="Publish substantiated finding"
      description="The entry is public. Do not include personal information such as names of private individuals, emails or phone numbers."
      trigger={<Button size="sm" variant="danger">Publish to registry</Button>}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Public entity reference" error={errors.publicEntityReference?.message} hint="e.g. a company name, website or email domain." required>
          <Input {...form.register('publicEntityReference')} />
        </Field>
        <Field label="Finding summary" error={errors.findingSummary?.message} hint="What was established, factually. 20–2000 characters." required>
          <Textarea rows={5} {...form.register('findingSummary')} />
        </Field>
        <CheckboxGroup legend="Evidence to reference" hint="Only fingerprints are published; files stay private.">
          {evidence.map((item) => <Checkbox key={item.id} value={item.id} label={item.original_filename} description={`SHA-256 ${item.sha256.slice(0, 16)}…`} {...form.register('evidenceIds')} />)}
        </CheckboxGroup>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" variant="danger" loading={pending}>Publish</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AppealDecisionForm({ appealId, originalStatus }: { appealId: string; originalStatus: string }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [overturn, setOverturn] = useState(false);
  const [newStatus, setNewStatus] = useState(originalStatus === 'substantiated' ? 'unsubstantiated' : 'substantiated');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await decideAppeal({ appealId, overturn, reason, newStatus: overturn ? newStatus : null });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      toast.success('Appeal decided.');
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen} title="Decide appeal" description="Appeals must be decided by a moderator other than the original decision maker."
      trigger={<Button size="sm">Decide appeal</Button>}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend className="text-sm font-medium text-slate-800">Outcome</legend>
          <div className="mt-2 space-y-2">
            <label className="flex items-center gap-2 text-sm"><input type="radio" name={`${id}-o`} checked={!overturn} onChange={() => setOverturn(false)} className="accent-navy-700" />Dismiss appeal — uphold the original decision ({originalStatus})</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name={`${id}-o`} checked={overturn} onChange={() => setOverturn(true)} className="accent-navy-700" />Uphold appeal — overturn the decision</label>
          </div>
        </fieldset>
        {overturn ? (
          <div className="space-y-1.5">
            <label htmlFor={`${id}-status`} className="block text-sm font-medium text-slate-800">Corrected outcome</label>
            <Select id={`${id}-status`} value={newStatus} onChange={(event) => setNewStatus(event.target.value)}>
              {['substantiated', 'unsubstantiated', 'inconclusive'].filter((s) => s !== originalStatus).map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="block text-sm font-medium text-slate-800">Reasoned decision</label>
          <Textarea id={`${id}-reason`} value={reason} onChange={(event) => setReason(event.target.value)} minLength={20} required />
        </div>
        {error ? <p role="alert" className="text-sm font-medium text-red-700">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" loading={pending}>Record decision</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function CorrectRegistryForm({ registryId, reference, summary }: { registryId: string; reference: string; summary: string }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ publicEntityReference: reference, findingSummary: summary, reason: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const result = await correctRegistryEntry(registryId, values);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      toast.success('Registry entry corrected.');
      setOpen(false);
      router.refresh();
    });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen} size="lg" title="Correct registry entry" description="Corrections are recorded in the case history with your reason."
      trigger={<Button size="sm" variant="secondary">Correct</Button>}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor={`${id}-ref`} className="block text-sm font-medium text-slate-800">Public entity reference</label>
          <Input id={`${id}-ref`} value={values.publicEntityReference} onChange={(e) => setValues({ ...values, publicEntityReference: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-sum`} className="block text-sm font-medium text-slate-800">Finding summary</label>
          <Textarea id={`${id}-sum`} rows={5} value={values.findingSummary} onChange={(e) => setValues({ ...values, findingSummary: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="block text-sm font-medium text-slate-800">Reason for correction</label>
          <Textarea id={`${id}-reason`} value={values.reason} onChange={(e) => setValues({ ...values, reason: e.target.value })} />
        </div>
        {error ? <p role="alert" className="text-sm font-medium text-red-700">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" loading={pending}>Save correction</Button>
        </div>
      </form>
    </Dialog>
  );
}
