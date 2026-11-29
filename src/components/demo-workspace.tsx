'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, Card, CardBody, CardHeader } from '@/components/ui/primitives';
import { demoAnalysis, type DemoScenario } from '@/lib/demo';
import { grantableFields, type CompensationField } from '@/lib/domain/consent';

const scenarios: { id: DemoScenario; label: string }[] = [
  { id: 'consistent', label: 'Consistent offer' },
  { id: 'suspicious', label: 'Suspicious offer' },
  { id: 'duplicate', label: 'Cross-account duplicate' },
];
// Compute once: changing consent never reruns analysis or loads OCR into the browser.
const results = Object.fromEntries(scenarios.map(({ id }) => [id, demoAnalysis(id)]));
const fields: { id: CompensationField; label: string; value: string }[] = [
  { id: 'total_ctc', label: 'Total CTC', value: 'INR 24,00,000 / year' },
  { id: 'job_title', label: 'Job title', value: 'Senior Software Engineer' },
  { id: 'fixed_compensation', label: 'Fixed compensation', value: 'INR 20,40,000 / year' },
];

function ConsentDemo() {
  const [selected, setSelected] = useState<CompensationField[]>(['total_ctc', 'job_title']);
  const [granted, setGranted] = useState<CompensationField[]>([]);
  const [state, setState] = useState<'private' | 'active' | 'revoked' | 'expired'>('private');
  const [history, setHistory] = useState<string[]>([]);
  function transition(next: typeof state, message: string) {
    setState(next);
    setHistory((previous) => [message, ...previous].slice(0, 6));
  }
  return (
    <Card>
      <CardHeader title="Share only what you choose" description="Fictional HR request from Sana at Fabrikam, for offer comparison, for 7 days." />
      <CardBody>
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <fieldset className="space-y-3">
              <legend className="mb-3 font-medium">Candidate view: approved fields</legend>
              {fields.map((field) => (
                <label key={field.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-slate-200 px-3 py-2">
                  <input type="checkbox" className="size-5 accent-navy-700" checked={selected.includes(field.id)}
                    onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, field.id] : previous.filter((id) => id !== field.id))} />
                  {field.label}
                </label>
              ))}
            </fieldset>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={selected.length === 0} onClick={() => {
                setGranted(grantableFields(fields.map(({ id }) => id), selected));
                transition('active', 'Candidate approved the selected fields for 7 days.');
              }}>Approve selected fields</Button>
              <Button variant="secondary" disabled={state !== 'active'} onClick={() => transition('revoked', 'Candidate revoked access. Further requests are denied.')}>Revoke access</Button>
              <Button variant="ghost" disabled={state !== 'active'} onClick={() => transition('expired', 'Seven days elapsed in this simulation. Access expired.')}>Simulate expiry</Button>
            </div>
            <p className="mt-3 text-sm text-slate-600">Changing a checkbox takes effect when you approve again.</p>
          </div>
          <section aria-labelledby="hr-preview" className="rounded-lg bg-slate-50 p-5">
            <h3 id="hr-preview" className="font-semibold">HR view</h3>
            <div aria-live="polite" aria-atomic="true" className="mt-4">
              <p className="mb-4 font-medium">Access: {state}</p>
              {state === 'active' ? <dl className="space-y-4">{fields.filter(({ id }) => granted.includes(id)).map((field) => (
                <div key={field.id}><dt className="text-sm text-slate-600">{field.label}</dt><dd className="font-medium">{field.value}</dd></div>
              ))}</dl> : <p>No compensation fields are available to this HR professional.</p>}
            </div>
          </section>
        </div>
        <details className="mt-6 border-t border-slate-200 pt-4">
          <summary className="cursor-pointer font-medium">Demo activity history</summary>
          {history.length ? <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{history.map((event, index) => <li key={`${index}-${event}`}>{event}</li>)}</ul> : <p className="mt-3 text-sm">No decisions yet.</p>}
        </details>
        <p className="mt-4 text-sm text-slate-600">This is a browser-only simulation. In the connected app, PostgreSQL checks identity, selected fields, revocation and expiry on every access and records the decision.</p>
      </CardBody>
    </Card>
  );
}

export function DemoWorkspace() {
  const [scenario, setScenario] = useState<DemoScenario>('consistent');
  const result = results[scenario]!;
  return (
    <div className="space-y-8">
      <Alert title="Interactive demo · fictional data">No account or Supabase connection required. Nothing is uploaded, saved or published. Automated risk indicators are not proof of fraud.</Alert>
      <Card>
        <CardHeader title="Inspect an offer" description="Compare three fixed examples using the same rules engine as the connected app." />
        <CardBody>
          <div role="group" aria-label="Offer scenario" className="flex flex-wrap gap-3">
            {scenarios.map(({ id, label }) => <Button key={id} variant={scenario === id ? 'primary' : 'secondary'} aria-pressed={scenario === id} onClick={() => setScenario(id)}>{label}</Button>)}
          </div>
          <div role="status" className="my-6 rounded-lg bg-slate-50 p-5">
            <p className="text-xl font-semibold capitalize">{result.riskLevel} risk · {result.riskScore}/100</p>
            <p className="mt-1 text-sm">{result.findings.length} explainable findings. Company confirmation is still required to verify this offer.</p>
          </div>
          <ul className="space-y-3">
            {result.findings.map((finding) => (
              <li key={finding.ruleId} className="rounded-md border border-slate-200 p-4">
                <h3 className="font-semibold">{finding.title}</h3>
                <p className="mt-1 text-sm font-medium text-slate-600">{finding.ruleId} · {finding.severity}</p>
                <p className="mt-2">{finding.description}</p>
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer font-medium text-navy-700">Evidence and next step</summary>
                  <p className="mt-2 break-words font-mono">{finding.evidence}</p>
                  <p className="mt-2">{finding.recommendation}</p>
                </details>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <ConsentDemo />
      <Card>
        <CardHeader title="A report is the start of an investigation" />
        <CardBody><ol className="grid list-decimal gap-6 pl-5 md:grid-cols-3">
          <li><strong>Report and evidence</strong><p className="mt-2 text-sm">A candidate submits a concern with supporting files. The allegation stays out of the public registry.</p></li>
          <li><strong>Independent review</strong><p className="mt-2 text-sm">A moderator reviews evidence and responses, then records a reasoned decision.</p></li>
          <li><strong>Publication and appeal</strong><p className="mt-2 text-sm">Only substantiated findings can be published. A different moderator reviews appeals.</p></li>
        </ol></CardBody>
      </Card>
    </div>
  );
}
