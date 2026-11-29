# Security

This document describes what is implemented and tested. OfferTrust makes **no compliance certification claims** (e.g. ISO 27001, SOC 2, DPDP, GDPR); those require independent assessment.

## Threat model

| Asset | Threats considered | Primary controls |
| --- | --- | --- |
| Offer documents | Access by other users; public links; tampering; disguised/malformed uploads | Private buckets, record-based storage policy, 60-second signed URLs, server-side validation (type, extension, magic bytes, structural integrity, size), SHA-256 bound to confirmations |
| Compensation data | HR or other users reading without consent; over-broad sharing; access after revocation/expiry | No HR read policy on records; single authorised function with field filtering; expiry/revocation/membership checked per call; access logs |
| Verification outcomes | Self-verification; automated "verified" claims; forged confirmations; replay of decisions | Only verified-company admins confirm; state-machine trigger; unique confirmation codes; state checks make decisions non-replayable |
| Roles & accounts | Privilege escalation via sign-up metadata or profile edits; trusting client role claims | Trigger ignores `moderator` in metadata; column-level grants exclude `role`/`status`; role loaded from DB on every request and in every function |
| Fraud registry | Publishing unsupported accusations; exposing personal data; no right of reply | Substantiated-only (function + trigger), evidence required, personal-data guard, party responses, appeals by a different moderator |
| Audit trail | Tampering or deletion | Append-only trigger for every role (including service role and table owner); written only by definer functions |
| Platform availability | Abuse of sensitive endpoints | Database-backed rate limits on uploads, consent requests, reference checks, reports, appeals, compensation access, auth events |
| Sessions | XSS token theft, CSRF, clickjacking | `@supabase/ssr` cookies, nonce-based CSP with `strict-dynamic`, Server Action origin checks, same-origin check on upload routes, `frame-ancestors 'none'` |

Out of scope / not mitigated: malware scanning of uploaded files, compromise of the Supabase project or hosting provider, and insider threats from platform owners holding the service-role key.

## Authentication

- Supabase Auth (email + password) via `@supabase/ssr`; sessions in HTTP-only cookies refreshed by `src/proxy.ts`.
- Email verification is enabled (`supabase/config.toml`); confirmation and recovery links use the token-hash flow handled by `/auth/confirm`, whose redirect target is restricted to an allow-list (no open redirect).
- Password policy: ≥ 10 characters with letters and digits, enforced in Zod and in Supabase Auth configuration.
- Sign-in errors are identical for unknown email and wrong password; password-reset requests always report success (no account enumeration through these forms).
- Sign-in, sign-out and password changes are written to the audit log (`record_auth_event`).
- Server code calls `supabase.auth.getUser()`, which validates the token with the Auth server, rather than trusting cookie contents.

## Authorisation

Three layers, each sufficient on its own for its scope:

1. **Permission matrix** (`src/lib/auth/permissions.ts`) — drives navigation and server-action guards (`requireActionSession('consent:request')`). Unit-tested.
2. **Route protection** — `requirePageSession(roles)` on every `/app` page; mismatched roles get 404.
3. **Database** — the authority:
   - RLS enabled on all 23 tables. Default Supabase grants are revoked and re-granted minimally: API roles can `SELECT` (filtered by policies); direct writes are limited to candidates' own `compensation_records`, profile name/headline, company descriptive fields and notification `read_at`.
   - All other writes go through `SECURITY DEFINER` functions with `search_path = ''` that check `auth.uid()`, active status, role, ownership, company membership and current state.
   - Functions that accept an explicit actor (`register_offer_document`, `register_fraud_evidence`, `submit_company_verification`, …) are executable by the service role only; the Next.js route authenticates the user first and passes the verified ID. API roles cannot call them (tested).
   - Internal helpers live in a `private` schema that is not exposed through the Data API; only the side-effect-free policy helpers are executable by `authenticated`.
   - Suspended accounts lose access everywhere because every helper treats them as having no role.

### Access-control model (summary)

| Data | Candidate | HR | Company admin | Moderator | Anonymous |
| --- | --- | --- | --- | --- | --- |
| Own offer documents, extractions, analysis | read; correct via function | — | — | only when flagged, rejected, disputed or reported | — |
| Compensation records | own: full | approved fields only via function | — | — | — |
| Consent requests / permissions / access logs | own | own | — | — | — |
| Verification requests & evidence | own | own reference checks | own company's | all | public confirmation lookup (no personal data) |
| Offer references | — | — | own company | all | — |
| Fraud reports & evidence | own | own | allegations about own company (reporter hidden) via function | all | — |
| Investigation timeline | party-visible events | party-visible events | party-visible events for own company | all incl. internal notes | — |
| Registry | published | published | published | all | published |
| Audit log | own events | own events | own events | all | — |

## Data protection

- Compensation is private by default and never returned by general profile or document queries.
- Raw document text is never stored. Similarity uses irreversible fingerprints (SHA-256, MinHash, LSH keys).
- When a candidate requests company confirmation, compensation is shared with the company only if the candidate opts in for that request.
- Duplicate detection never reveals another user's document ID or details; cross-account matches are reported generically.
- The public confirmation record shows company, confirmed fields, timestamp and document fingerprint — no names or amounts.
- The public registry rejects emails and phone numbers; reporter identities are never exposed to companies.
- Audit metadata excludes passwords, tokens, document contents and compensation values (it records field *names*, not values).
- Error messages: only messages raised deliberately by OfferTrust functions (`OT4xx`) reach users; all other database errors become generic messages.

## File security

- Upload route handlers: same-origin check, authentication, permission check, rate limit, 10 MiB file limit, sanitised file names. The multipart stream is capped at 10 MiB plus 64 KiB of framing before parsing, including when Content-Length is absent or false.
- Validation (`src/lib/domain/files.ts`): declared MIME must be PDF/PNG/JPEG, the extension must match the MIME type, magic bytes must match, and the file must be structurally complete (`%%EOF`, PNG `IEND`, JPEG `FFD9`).
- Fingerprint computed on the server; object stored with `upsert: false` in an owner-scoped path; database registration verifies the path prefix; orphaned objects are removed if registration fails.
- Buckets are private with MIME and size restrictions; no client write policies exist.
- File access: `/api/files/<kind>/<id>` looks up the record and signs a 60-second URL *as the user*, so both RLS and the storage policy must allow it; responses are `no-store` and `no-referrer`.

## Consent enforcement

`access_shared_compensation(permission_id)` (the only path from HR to compensation):
1. caller must be an active HR user (rate-limited: 60/hour);
2. permission must exist and belong to the caller;
3. caller must still be an active member of the company the permission was granted to;
4. permission must not be revoked and `expires_at` must be in the future;
5. only `granted_fields` are returned (currency only if a monetary field is granted);
6. every attempt is logged in `compensation_access_logs` with the outcome; the candidate sees all attempts.

Candidates can only grant a subset of the requested fields and at most the requested duration (≤ 90 days). Revocation is immediate. Tests cover unauthorised, unapproved-field, expired, revoked, other-HR and removed-member cases.

## Audit trail

`private.log_event` writes `audit_logs` rows (event ID, actor ID, actor role, action, resource type and ID, non-sensitive metadata, timestamp) from inside the same transaction as the change. Recorded events include account creation, sign-in/out, password changes, company registration/verification/decisions, membership changes, document upload, fingerprinting, extraction, corrections, analysis, verification requests and decisions, moderation decisions, offer references, consent requests/approvals/rejections/revocations, compensation access (granted and denied), fraud reports, evidence uploads, assignments, status changes, notes, party responses, registry publication/correction/withdrawal, appeals and decisions, account status and role changes.

## Abuse and replay protection

- Fixed-window rate limits stored in PostgreSQL (shared by all app instances): uploads 20/h, evidence 30/h, company documents 10/h, consent requests 30/h, reference checks 20/h, compensation access 60/h, reports 10/h, party responses 10/h, appeals 5/day, company registration 5/day, auth events 60/h.
- Privileged decisions lock the row (`FOR UPDATE`) and require a specific current state, so replaying a confirmation, consent decision, case decision or appeal decision fails with `OT409`. Partial unique indexes prevent duplicate pending requests.
- Server Actions include Next.js origin checks; upload handlers compare the complete Origin (scheme, hostname and port) against NEXT_PUBLIC_SITE_URL, or the request URL when unset. Forwarded-host headers cannot override this decision. Configure the canonical site URL behind a reverse proxy.

## HTTP hardening

`next.config.ts` and `src/proxy.ts` set: CSP with per-request nonce and `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`; `X-Frame-Options: DENY`; `X-Content-Type-Options: nosniff`; `Referrer-Policy`; `Permissions-Policy`; HSTS; `Cross-Origin-Opener-Policy`; `X-Powered-By` removed. Verified by an automated Playwright test.

## Secrets

- `SUPABASE_SERVICE_ROLE_KEY` is read only in `src/server/**`, which imports `server-only`; a build fails if such a module is imported by client code. No secret is prefixed `NEXT_PUBLIC_`.
- `.env*` files are git-ignored; `.env.example` documents every variable without values.
- The seed script refuses non-local Supabase URLs unless explicitly allowed and never hard-codes passwords.

## Known limitations

- **Not executed in the build environment**: Supabase Auth, the Data API and Storage were unavailable there, so the HTTP/Storage integration paths (sign-up/sign-in, uploads, signed URLs, server actions over the network) were verified by type-checking, a production build and code review, not by running them. The database logic they call is covered by 54 passing database tests. The full-stack Playwright suite is provided for running against `supabase start`.
- No antivirus/malware scanning of uploads; validation is structural only.
- PDF digital signatures are detected (pdf.js) but not cryptographically validated.
- Scanned PDFs without a text layer are not OCR'd (images are); candidates can enter details manually.
- HR consent requests reveal whether an email belongs to an active candidate account (bounded by rate limits and restricted to HR members of verified companies).
- Failed sign-in attempts are recorded by Supabase Auth's own logs, not in `audit_logs`.
- `style-src` allows `'unsafe-inline'` (required by component libraries using style attributes).
- No self-service account deletion or data export yet.
- Rules and similarity are heuristics: they produce risk indicators, may yield false positives/negatives, and never constitute proof.
