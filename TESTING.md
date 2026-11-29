# Testing

> This document retains historical suite descriptions and measurements from the original ZIP. For this revision see [CURRENT-VALIDATION.md](docs/CURRENT-VALIDATION.md). Current evidence uses `current-*` filenames. New tests cover bounded uploads, complete-origin checks, proxy redirects/cookies, configuration and the no-backend demo.

All numbers below come from runs in the build environment on 29 Nov 2026. Raw outputs are saved in [`docs/test-results/`](docs/test-results). Nothing here is estimated.

## Summary

| Suite | Tool | Tests | Result | Command |
| --- | --- | --- | --- | --- |
| Unit | Vitest | 86 | **86 passed** | `npm test` |
| Component (incl. axe-core) | Vitest + React Testing Library + jsdom | 11 | **11 passed** | `npm test` |
| Database security & workflows | Vitest + PostgreSQL 16 | 54 | **54 passed** | `npm run test:db` |
| E2E — public pages, desktop + mobile | Playwright + axe-core | 20 | **20 passed** | `npx playwright test --project=public --project=mobile-public` |
| E2E — full stack (7 scenarios, role boundaries, authenticated accessibility) | Playwright + axe-core | 26 | **not run here** (see below) | `npx playwright test --project=full-stack` |
| Type checking | `tsc --noEmit` (strict) | — | 0 errors | `npm run typecheck` |
| Lint | ESLint (next/core-web-vitals, typescript) | — | 0 problems | `npm run lint` |
| Production build | `next build` | 45 routes | success | `npm run build` |

**Coverage** (V8, `npm run test:coverage`, scope `src/lib/**` and `src/server/pipeline/**`): statements 92.41 %, branches 85.15 %, functions 90.10 %, lines 92.41 %. Coverage of SQL is not measured by a tool; SQL behaviour is covered by the database suite described below.

## Unit tests (`tests/unit`)

| File | What it proves |
| --- | --- |
| `files-and-hashing.test.ts` | Valid PDF/PNG/JPEG accepted; empty, oversized, unsupported, wrong-extension, disguised (magic-byte mismatch) and truncated files rejected; file-name sanitisation; SHA-256 standard vector; identical bytes → identical hash, one-byte change → different hash |
| `extraction.test.ts` | Amount parsing (Indian and international formats, LPA, lakh, crore, k), date parsing (6 formats, invalid dates rejected), currency detection, structured extraction from offer text, missing-field confidence, **real PDF text-layer extraction and real Tesseract OCR of the demo PNG**, explicit "OCR not configured" state |
| `text-fingerprint.test.ts` | Normalisation, shingling, deterministic MinHash within signed 32-bit range, same template with different figures = similar, different candidate = similar but not identical, unrelated text dissimilar, LSH keys per band |
| `risk-engine.test.ts` | Legitimate offer → LOW with only the positive REF-003; suspicious offer → HIGH with CMP-001, DATE-001, MAIL-002, MAIL-003, REF-001, DOC-003, DOC-004; duplicate rules (same account info, cross-account high, templates not accused, compensation-changed copy, reused reference); compensation, date, webmail, look-alike vs legitimate subdomain, company, reference, document, correction and dispute rules; scoring thresholds; catalogue completeness |
| `domain-models.test.ts` | Consent states (active/expired/revoked, boundary at expiry), grantable fields subset/order, expiry maths; verification and investigation state machines; permission matrix (moderator-only capabilities, consent sides, no self-service moderator, navigation per role) |
| `validation-and-errors.test.ts` | Zod schemas (sign-up role/password/terms, money and date normalisation, consent request limits, confirmation rules, report rules); database error mapping hides internal details; Zod errors become field errors; **pipeline integration: demo PDF → extraction → database context parsing → analysis = HIGH** |

## Component tests (`tests/components`)

React Testing Library in jsdom, with `axe-core` run on rendered output: accessible `Field` wiring (label, hint, error, `aria-invalid`), text-based status badges, sign-in validation and server-error alert, consent approval sending only the fields left selected (and clamping duration), "select at least one field" error and decline, approval disabled without a record, upload pre-validation with an accessible error, successful upload redirect, findings list content and "not proof of authenticity" empty state.

## Database security and workflow tests (`tests/db`)

`tests/db/global-setup.ts` creates a fresh database, applies `tests/db/supabase-shim.sql` (Supabase's `anon`/`authenticated`/`service_role` roles and default grants, `auth.users`, `auth.uid()`, `storage.buckets/objects`, `storage.foldername`) and then every migration in order. Each test then runs SQL exactly as PostgREST does: `SET LOCAL ROLE authenticated` plus `request.jwt.claims` for the simulated user (or `anon` / `service_role`).

Security tests required by the specification:

| Requirement | Test |
| --- | --- |
| Candidate A cannot access Candidate B's records | `access-control.test.ts` › documents, extractions, fingerprints, analysis, compensation, notifications; corrections by A on B's document fail |
| HR cannot access compensation without consent | `consent.test.ts` › "HR cannot read compensation records without consent", arbitrary permission ID denied |
| HR cannot access unapproved fields | `consent.test.ts` › Scenario 4 returns only `total_ctc` and `job_title`; candidates cannot grant unrequested fields or longer durations |
| Expired consent is rejected | `consent.test.ts` › expired permission → `denied` / `expired` |
| Revoked consent is rejected | `consent.test.ts` › Scenario 5: granted, revoked, then denied; both attempts logged |
| Company A cannot access Company B's private records | `access-control.test.ts` › offer references, verification requests, issuing references, updating company; self-verification blocked |
| Normal users cannot invoke moderator actions | `access-control.test.ts` › candidate, HR and company admin get `OT403` for metrics, account suspension, case transitions |
| Private storage objects cannot be retrieved without authorisation | `fraud.test.ts` › storage policies: owner yes; other candidate, anonymous, moderator (until flagged) no; client inserts blocked; all buckets private |

Further coverage: role escalation via profile update or sign-up metadata blocked; service-only functions refused to API roles; suspended accounts lose access; moderators cannot suspend themselves or other moderators; audit log immutable even for the service role and table owner; rate limiting (`OT429` after 20 reference checks/hour); exact same-account and cross-account duplicates (with no foreign IDs leaked); LSH similarity with compensation difference; correction history; company confirmation → VERIFIED and public record without personal data; replay of a decision rejected; compensation hidden from companies unless shared; disputes flag documents; unverified companies cannot be asked; HR reference checks and reference status; state machines identical in SQL and TypeScript (all 25 + 64 pairs); automated analysis never overrides authoritative outcomes; fraud reporting, evidence, evidence requests, party responses, internal vs party-visible notes, substantiation requires evidence, invalid transitions; registry accepts only substantiated cases even from the service role; personal-data guard; appeals require a different moderator and can withdraw entries.

## End-to-end tests (`tests/e2e`)

- `public.spec.ts` (**ran: 20/20**, desktop Chrome and Pixel 7 viewport): landing, sign-in, sign-up, forgot-password and verify pages render and have **no axe violations for WCAG 2.0/2.1/2.2 A and AA tags**; skip link moves focus; sign-up validation errors are announced (`aria-invalid`) and the moderator role is not offered; security headers and nonce CSP are present; unauthenticated API calls are rejected.
- `scenarios.spec.ts` (**written, not run here**): the seven demonstration scenarios end-to-end through the UI, including real OCR and asynchronous analysis.
- `access-control.spec.ts` (**written, not run here**): unauthenticated redirect, registration with email confirmation, six cross-role URL denials (404), cross-user file access denied, and axe checks on eleven authenticated pages across all four roles.

### What was not run

The build environment had PostgreSQL but no Supabase Auth, Data API (PostgREST) or Storage services: container registries were unreachable and running the downloaded service binaries was not permitted. Consequently the **26 full-stack E2E tests**, the **seed script**, and the HTTP paths through Supabase (auth calls, `rpc()` over the network, storage upload/download/signing) were **not executed**. They are type-checked, lint-clean and part of a successful production build, and the database functions and policies they rely on are exercised by the 54 database tests. To run them:

```bash
supabase start && supabase db reset
cp .env.example .env.local   # fill in keys from `supabase start`
DEMO_PASSWORD='Demo-Password-2026' npm run seed
npm run build
DEMO_PASSWORD='Demo-Password-2026' npx playwright test --project=full-stack
```

Run the scenario suite on a freshly seeded database (it creates documents, requests and cases). Set `CHROME_PATH` if you use a system Chrome instead of `npx playwright install chromium`.

## Performance measurements

`scripts/measure-db-performance.ts` builds a throwaway database with 2,000 users and 20,000 documents (10 % sharing one template signature to simulate a popular employer template) and times each query 25 times as the role that runs it, with RLS active. Results (`docs/performance-results.json`, local PostgreSQL 16):

| Query | Median | p95 |
| --- | --- | --- |
| Candidate offer list, page of 20 (RLS) | 0.95 ms | 1.50 ms |
| Current extraction via view (RLS) | 1.13 ms | 1.73 ms |
| Exact duplicate lookup by SHA-256 | 0.21 ms | 0.60 ms |
| Similarity matching, typical document | 17.9 ms | 28.4 ms |
| Similarity matching, template with ~2,000 look-alikes | 34.7 ms | 48.1 ms |
| Full analysis context | 18.0 ms | 24.7 ms |
| Admin dashboard metrics | 17.3 ms | 24.8 ms |
| Moderator review queue (RLS) | 4.05 ms | 6.33 ms |
| Consent-checked compensation access (logged) | 0.58 ms | 1.02 ms |

The first measurement found problems that were then fixed: the moderator queue took **1,231 ms** (per-row RLS function → rewritten set-based), admin metrics **353 ms** (non-indexable JSONPath filter and 14 unindexed daily scans → GIN containment, one grouped query, `created_at` index), and matching scanned every look-alike of a popular template (→ lateral lookups with capped candidate sets).

Front end (production build, local server, Chrome, uncompressed bytes; `docs/test-results/frontend-performance.jsonl`): landing page 491 KiB JS / 37 KiB CSS, first contentful paint 252 ms; sign-in 687 KiB JS, FCP 172 ms. Moving the TanStack Query and toast providers out of the root layout reduced the landing page from 552 KiB and sign-in from 713 KiB. Tesseract OCR of the demo PNG took 0.85–1.34 s.

## Test data

All test and demo data is fictional; documents are generated by `scripts/generate-demo-documents.ts` and committed in `demo/documents/`.
