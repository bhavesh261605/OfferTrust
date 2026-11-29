# OfferTrust

**Start with [START-HERE.md](START-HERE.md).** Run `npm ci`, `npm run dev`, then visit `/demo` for an interactive demonstration without a Supabase account. See [current validation](docs/CURRENT-VALIDATION.md) for this revision's results; the original test outputs below are historical.

**Trust every offer. Verify every opportunity.**

OfferTrust is a full-stack platform where candidates, HR professionals and companies upload, verify and access recruitment offer information. It detects fake and duplicate offer letters, shares compensation only with field-level, time-limited consent, and runs an evidence-backed fraud reporting, investigation and registry process — with every sensitive action written to an append-only audit trail.

Built with Next.js 16 (App Router, TypeScript), Tailwind CSS v4, Supabase (Auth, PostgreSQL with Row Level Security, private Storage), Tesseract OCR and Playwright/Vitest.

| Document | Contents |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, data model, verification engine, consent and investigation workflows |
| [SECURITY.md](SECURITY.md) | Threat model, access-control model, RLS, storage, consent enforcement, audit, known limitations |
| [FEATURES.md](FEATURES.md) | Every challenge requirement mapped to features, code, tests and demo scenarios |
| [TESTING.md](TESTING.md) | Test strategy, commands and the actual results |
| [ACCESSIBILITY.md](ACCESSIBILITY.md) | WCAG 2.2 AA approach, checks performed and remaining limitations |
| [EVALUATION.md](EVALUATION.md) | Evaluation matrix across the six judging parameters |

---

## The problem

Recruitment fraud relies on convincing offer letters, impersonated recruiters and unverifiable salary claims. Candidates cannot easily prove an offer is genuine; employers cannot see forgeries in circulation; HR teams negotiating against a competing offer have no consent-respecting way to verify it. OfferTrust addresses four requirements:

1. **Detect fake or duplicate offer letters** — server-side SHA-256 fingerprints, exact / cross-account / similar-document detection, OCR extraction and 37 explainable anomaly rules; authoritative verification only through company confirmation.
2. **Consent-based sharing of verified compensation** — compensation is private by default; candidates approve individual fields for a named HR professional, purpose and duration, and can revoke at any time. Every access attempt is authorised in the database and logged.
3. **A transparent, accountable ecosystem** — company verification by moderators, company-issued offer references, public confirmation records, and an immutable audit log.
4. **Fraud reporting and a verified blacklist** — evidence uploads, moderator investigations with documented reasons, the right to respond and appeal, and a registry that only accepts substantiated findings.

## Roles

| Role | How the role is obtained | Main capabilities |
| --- | --- | --- |
| Candidate | Self-service sign-up | Upload offers, correct extraction, request company confirmation, manage compensation, approve/revoke HR access, report fraud, appeal |
| HR professional | Self-service sign-up, then approval by a verified company's admin | Reference checks, consent requests, view only approved fields, report fraud |
| Company administrator | Self-service sign-up; company must be verified by a moderator | Register company, manage HR members, issue offer references, confirm/dispute offers, respond to cases, appeal findings |
| Platform moderator | Assigned only by the platform owner (`admin_set_user_role`, service role) | Review companies and flagged offers, investigate cases, publish/correct/withdraw registry entries, decide appeals, suspend accounts, read the audit log |

## Quick start (local)

Prerequisites: Node.js ≥ 20.9, the [Supabase CLI](https://supabase.com/docs/guides/cli) and Docker (for `supabase start`).

```bash
npm install
supabase start                 # local Postgres, Auth, Storage, Mailpit/Inbucket
supabase db reset              # applies supabase/migrations/* (schema, RLS, functions, buckets)
cp .env.example .env.local     # paste the API URL, anon key and service_role key printed by `supabase start`
DEMO_PASSWORD='Demo-Password-2026' npm run seed   # fictional demo users and companies
npm run dev                    # http://localhost:3000
```

Email confirmation is enabled. Locally, confirmation and password-reset emails appear in the mail catcher at http://127.0.0.1:54324. The templates in `supabase/templates/` link to `/auth/confirm` (token-hash flow used by `@supabase/ssr`).

### Hosted Supabase / production

1. Create a Supabase project, then `supabase link` and `supabase db push` to apply the migrations.
2. In Auth settings set the Site URL and add `https://<your-domain>/auth/confirm` as a redirect URL; copy the two email templates from `supabase/templates/`.
3. Set the environment variables below in your host (for example Vercel). `SUPABASE_SERVICE_ROLE_KEY` must only be configured as a server-side secret.
4. `npm run build && npm start` (or deploy to Vercel). Document processing uses the Node.js runtime.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase API URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Public anon key (requests run under the user's JWT and RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Server-only key for trusted operations (file storage, fingerprint registration, analysis) |
| `NEXT_PUBLIC_SITE_URL` | recommended | Base URL for confirmation and reset links |
| `OCR_IMAGE_PROVIDER` | no | `tesseract` (default) or `disabled`; PDFs use their text layer regardless |
| `DEMO_PASSWORD` | seed only | Password for all demo accounts (random and printed once if unset) |
| `ALLOW_REMOTE_SEED` | seed only | The seed refuses non-local URLs unless `true` |
| `TEST_DATABASE_URL` | tests only | PostgreSQL used by the database tests (a fresh database is created) |

## Demo workflow

`npm run seed` creates these fictional accounts (all with `DEMO_PASSWORD`), two verified companies (Northwind Labs, Fabrikam Systems), one company awaiting verification (Contoso Retail) and the offer references printed on the demo letters. Demo files are in `demo/documents/` (regenerate with `npm run demo:documents`).

| Account | Role |
| --- | --- |
| aarav.mehta@demo.offertrust.example | Candidate |
| isha.nair@demo.offertrust.example | Candidate |
| rohan.gupta@northwindlabs.example | Company admin — Northwind Labs (verified) |
| meera.joshi@fabrikam.example | Company admin — Fabrikam Systems (verified) |
| vikram.desai@contoso-retail.example | Company admin — Contoso Retail (pending review) |
| sana.qureshi@fabrikam.example | HR professional — Fabrikam Systems |
| anita.rao@moderation.offertrust.example | Moderator |
| daniel.fernandes@moderation.offertrust.example | Moderator (second reviewer for appeals) |

1. **Legitimate offer** — As Aarav, upload `legit-offer-aarav-mehta.pdf` on *My offers*. It is fingerprinted, extracted and analysed (low risk; reference `OFR-NWL2026A1` recognised). Click *Request verification* → Northwind. As Rohan, open *Confirmations*, compare the claims with the reference record and confirm. The offer becomes **Verified** and a confirmation code is issued; anyone can check it at `/verify/<code>`.
2. **Exact duplicate** — As Aarav, upload the same PDF again. SHA-256 matching flags the exact duplicate and links the original document.
3. **Suspicious offer** — Upload `suspicious-offer-aarav-mehta.pdf`. Findings include components exceeding CTC (CMP-001), joining before issue date (DATE-001), a look-alike sender domain (MAIL-002/003), an unrecognised reference (REF-001) and editing-tool metadata (DOC-003/004). Status: **Flagged**. Click *Report / investigate*.
4. **Consent-based sharing** — As Aarav, *Add to compensation records* from the verified offer. As Sana, *Sharing* → *New access request* to Aarav. As Aarav, *Review* → keep only Total CTC and Job title → approve. As Sana, *View shared data*: only those two fields are returned.
5. **Revocation** — As Aarav, *Revoke*. As Sana, *View shared data* again: the database denies access, and Aarav's access history shows the denied attempt.
6. **Fraud investigation** — Submit the report from step 3 and upload `evidence-recruiter-chat.png`. As Anita, open *Investigations* → the case → *Assign to me* → *Change status* → Substantiated with a documented reason.
7. **Verified fraud registry** — Still as Anita, *Publish to registry*. The public `/registry` lists the finding with evidence fingerprints, decision and appeal status. As Rohan (*Cases about us*) the company can respond and appeal; Daniel (not Anita) must decide the appeal.

Image OCR: upload `legit-offer-isha-nair.png` as Isha to see Tesseract extraction.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js development server, production build, production server |
| `npm run lint` / `typecheck` | ESLint (Next.js core-web-vitals + TypeScript rules) / `tsc --noEmit` |
| `npm test` | Unit and component tests (Vitest, React Testing Library, axe-core) |
| `npm run test:coverage` | Same with V8 coverage |
| `npm run test:db` | Database security and workflow tests against PostgreSQL (RLS, functions, storage policies) |
| `npm run test:e2e` | Playwright: `--project=public` runs without a backend; `--project=full-stack` needs a seeded Supabase stack |
| `npm run db:types` | Regenerates `src/types/database.ts` from a migrated database (equivalent to `supabase gen types`) |
| `npm run seed` | Creates the demo environment (local Supabase only by default) |
| `npm run demo:documents` | Regenerates the fictional demo documents |
| `npx tsx scripts/measure-db-performance.ts` | Measures hot-path query latency under RLS on synthetic volume |

## Project structure

```
supabase/
  migrations/        11 ordered SQL migrations: schema, RLS, workflow functions, storage, grants
  templates/         Auth email templates (token-hash links)
  config.toml        Supabase CLI configuration
src/
  app/               Routes: public site, auth, /app (role areas), /api (uploads, files, status)
  components/        UI primitives (shadcn-style), feature components, dashboards
  lib/               Isomorphic domain logic (validation, hashing, extraction, similarity,
                     risk rules, state machines, permission matrix) — no I/O
  server/            Server-only code: Supabase clients, auth/session, errors, OCR providers,
                     processing pipeline, server actions, queries, secure uploads
  types/database.ts  Generated database types
tests/
  unit/ components/  Vitest suites
  db/                PostgreSQL RLS / workflow tests (+ Supabase compatibility shim)
  e2e/               Playwright suites
scripts/             Seed, demo documents, type generation, performance measurement
demo/documents/      Fictional offer letters and evidence
docs/                Performance results and saved test outputs
```

## Known limitations

See the dedicated sections in [SECURITY.md](SECURITY.md#known-limitations), [TESTING.md](TESTING.md#what-was-not-run) and [EVALUATION.md](EVALUATION.md#remaining-deficiencies). The most important: the full-stack Playwright suite and the seed script were written but could not be executed in the build environment, which had no Supabase Auth/API/Storage services available. All database logic they exercise is covered by the database test suite, which did run.
