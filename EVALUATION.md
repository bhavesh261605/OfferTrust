# Evaluation evidence

The six supplied judging criteria are covered below. The rubric explains High/Medium/Low impact but does not assign those tiers to specific criteria or give numerical thresholds. No tier assignment or score is invented here.

Start with [START-HERE.md](START-HERE.md) and the no-account `/demo`, then review [current validation](docs/CURRENT-VALIDATION.md).

| Criterion | Implementation and improvements | Evidence | Remaining limits |
| --- | --- | --- | --- |
| Code Quality | Strict TypeScript, layered domain/server/UI modules, shared Zod validation and cookie policy, reusable UI, local setup/preflight, reproducible build commands | TypeScript, ESLint and production build; source under src/lib, src/server and src/components | Some existing role workspaces are large components; local setup helper needs a Docker-backed run |
| Security | RLS and workflow authorization, private storage, actual streamed upload-size enforcement, complete-origin checks, explicit HttpOnly/SameSite session cookies, refreshed cookies/CSP preserved on redirects, public queries independent of service-role keys, unique test databases | 54 database tests plus upload/proxy/configuration regression tests and browser API/header checks; production dependency audit | No malware scanner, cryptographic PDF signature validation or external penetration test; Supabase HTTP integration unverified here |
| Efficiency | Anonymous pages skip Auth calls, session memoization, bounded upload parsing, indexed/paginated queries, capped similarity candidates, asynchronous OCR, precomputed demo results | Proxy tests assert no anonymous backend calls; oversized-stream cancellation test; existing SQL workflow tests | Original 20,000-document benchmark is historical, not remeasured here; OCR concurrency and durable job recovery remain future work |
| Testing | Unit/component/real OCR tests, PostgreSQL security/workflow suite, public desktop/mobile E2E with axe, coverage gates and CI; authenticated file test now creates its own fixture | Current raw logs and coverage in docs/test-results/current-*; .github/workflows/quality.yml | Full-stack Supabase browser suite, setup helper and GitHub workflow have not run in this revision |
| Accessibility | Semantic landmarks/headings, native keyboard controls, fieldsets/labels, live announcements, readable text-based risk states, focus styles, responsive demo, native evidence disclosures | WCAG 2.0/2.1/2.2 A/AA axe checks on tested public pages and demo, desktop/mobile interactions, screenshot review | Automated checks cover tested states only; manual screen-reader and authenticated-page browser review still required |
| Problem Statement Alignment | Existing offer verification, duplicate detection, field-level consent, company confirmation, evidence-backed investigations/registry and appeals; no-account demo makes risk and privacy behavior reviewable | FEATURES.md maps requirements; README.md describes seven connected scenarios; database/engine/OCR tests verify key logic | Demo consent is explicitly simulated; real company confirmation and complete live journeys still require backend setup |

## Suggested judging sequence

1. Compare suspicious and duplicate signals in `/demo`, inspect evidence, and approve/revoke/expire sharing.
2. Inspect cross-user isolation and field-level consent tests in tests/db.
3. Run npm run check, npm run build, and npm run test:public.
4. Provision local Supabase and run the authenticated scenarios before treating the submission as fully integrated.

## Scope of claims

Risk signals are not findings of fraud, and low risk is not verification. Only company confirmation verifies an offer. Only substantiated investigations enter the registry, with appeals supported. Missing backend configuration is shown as unavailable, never as a clean registry or successful verification. This is a runnable public demo plus a backend-ready application, not a claimed fully connected production deployment.
