import { Building2, Fingerprint, KeyRound, ScrollText, ShieldAlert, ShieldCheck, UserRound, Users } from 'lucide-react';
import Link from 'next/link';
import { PublicPage } from '@/components/site-chrome';
import { RULE_CATALOG } from '@/lib/domain/risk/catalog';
import { buttonVariants } from '@/components/ui/button';

const RULE_COUNT = Object.keys(RULE_CATALOG).length;

const pillars = [
  {
    icon: Fingerprint,
    title: 'Detect fake and duplicate offers',
    body: `Every upload is fingerprinted with SHA-256 on the server, checked for exact and cross-account duplicates, compared against similar documents and analysed by ${RULE_COUNT} explainable rules.`,
  },
  {
    icon: KeyRound,
    title: 'Consent-based compensation sharing',
    body: 'Compensation is private by default. Candidates approve individual fields for a named HR professional, purpose and duration — and can revoke access at any time.',
  },
  {
    icon: ScrollText,
    title: 'Transparent and accountable',
    body: 'Verification comes from authorised company confirmation, not from automation. Every sensitive action is written to an append-only audit trail.',
  },
  {
    icon: ShieldAlert,
    title: 'Evidence-backed fraud registry',
    body: 'Reports are investigated by moderators. Only substantiated findings with evidence are published, with a right to respond and appeal.',
  },
];

const steps = [
  ['Upload', 'A candidate uploads an offer letter. It is validated, fingerprinted and stored privately.'],
  ['Analyse', 'Text is extracted (PDF text layer or OCR) and checked for duplicates and inconsistencies.'],
  ['Confirm', 'The issuing company confirms the offer. Only then does it become Verified.'],
  ['Share', 'The candidate shares selected compensation fields with an HR professional, time-limited.'],
];

const roles = [
  { icon: UserRound, title: 'Candidates', body: 'Own your offers and compensation. See who accessed what, and when.' },
  { icon: Users, title: 'HR professionals', body: 'Run reference checks and request consent-based compensation access.' },
  { icon: Building2, title: 'Companies', body: 'Issue offer references, confirm genuine offers and dispute forgeries.' },
  { icon: ShieldCheck, title: 'Moderators', body: 'Investigate reports, decide with documented reasons and manage the registry.' },
];

export default function LandingPage() {
  return (
    <PublicPage>
      <section className="bg-navy-900 text-white">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:px-8">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-emerald-300">Recruitment offer verification</p>
            <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Trust every offer.<br />Verify every opportunity.</h1>
            <p className="mt-6 max-w-xl text-lg text-navy-100">
              OfferTrust connects candidates, HR professionals and employers to verify offer letters, share compensation only with consent,
              and hold recruitment fraud to account with evidence.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/demo" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>Try the interactive demo</Link>
              <Link href="/signup" className={buttonVariants({ variant: 'success', size: 'lg' })}>Create a free account</Link>
              <Link href="/registry" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>Browse the fraud registry</Link>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-6">
            <p className="text-sm font-semibold text-navy-100">How a verification is decided</p>
            <ol className="mt-4 space-y-4">
              {steps.map(([title, body], index) => (
                <li key={title} className="flex gap-4">
                  <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-sm font-semibold text-emerald-300">{index + 1}</span>
                  <span>
                    <span className="block font-medium">{title}</span>
                    <span className="block text-sm text-navy-200">{body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8" aria-labelledby="pillars-heading">
        <h2 id="pillars-heading" className="text-2xl font-semibold tracking-tight text-slate-900">Built around four commitments</h2>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {pillars.map(({ icon: Icon, title, body }) => (
            <article key={title} className="rounded-lg border border-slate-200 bg-white p-6">
              <Icon className="size-6 text-navy-700" aria-hidden="true" />
              <h3 className="mt-3 text-lg font-semibold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white" aria-labelledby="roles-heading">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <h2 id="roles-heading" className="text-2xl font-semibold tracking-tight text-slate-900">One ecosystem, four clear roles</h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {roles.map(({ icon: Icon, title, body }) => (
              <div key={title}>
                <Icon className="size-5 text-emerald-700" aria-hidden="true" />
                <h3 className="mt-2 font-semibold text-slate-900">{title}</h3>
                <p className="mt-1 text-sm text-slate-600">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="privacy" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className="text-2xl font-semibold tracking-tight text-slate-900">Privacy approach</h2>
        <ul className="mt-6 grid gap-4 text-sm text-slate-700 md:grid-cols-3">
          <li className="rounded-lg border border-slate-200 bg-white p-5">Documents are stored in private storage and opened only through short-lived signed links after an authorisation check.</li>
          <li className="rounded-lg border border-slate-200 bg-white p-5">Document text is never stored. Similarity is computed from irreversible fingerprints.</li>
          <li className="rounded-lg border border-slate-200 bg-white p-5">The public registry contains substantiated findings only and never personal contact details.</li>
        </ul>
      </section>
    </PublicPage>
  );
}
