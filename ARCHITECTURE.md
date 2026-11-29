# Architecture

## System overview

```mermaid
flowchart LR
  subgraph Browser
    UI[React UI<br/>RSC pages + client forms]
  end
  subgraph Next.js server (Node.js runtime)
    P[proxy.ts<br/>CSP nonce, session refresh]
    RSC[Server Components<br/>queries as the user]
    SA[Server Actions<br/>Zod validation]
    API[Route handlers<br/>uploads, signed files, status]
    PIPE[Processing pipeline<br/>OCR → extraction → fingerprints → rules]
  end
  subgraph Supabase
    AUTH[Auth]
    PG[(PostgreSQL<br/>RLS + SECURITY DEFINER workflows<br/>audit log, rate limits)]
    ST[(Private Storage<br/>3 buckets)]
  end
  UI --> P --> RSC
  UI --> SA
  UI --> API
  RSC -- user JWT --> PG
  SA -- user JWT, rpc() --> PG
  API -- user JWT: authorise + sign URL --> ST
  API -- service role: store file, register fingerprint --> PG & ST
  API -. after() .-> PIPE
  PIPE -- service role --> PG
  PIPE -- download --> ST
  SA --> AUTH
```

**Design principle: authorisation lives in the database.** Every table has Row Level Security; every state change goes through a `SECURITY DEFINER` PostgreSQL function that derives the caller from `auth.uid()`, checks role, ownership, membership and state, applies the change, writes notifications and audit events — in one transaction. The Next.js layer validates input (Zod), calls these functions with the user's session and renders results. A bug in the UI or an action can therefore not grant access by itself, and the same rules apply to any client of the Supabase API.

## Frontend

- **Next.js 16 App Router**, React 19, TypeScript (strict, `noUncheckedIndexedAccess`).
- **Server Components** load data directly with the user-scoped Supabase client (RLS applies). Pages are role-guarded by `requirePageSession(roles)`; a role mismatch returns 404 so protected areas are not revealed.
- **Client components** only where interaction is needed: forms (React Hook Form + Zod resolvers sharing the server schemas), dialogs (Radix), the upload widget, the notification bell and processing poller (TanStack Query), the HR shared-data viewer (TanStack `useMutation`).
- **UI kit**: shadcn-style primitives in `src/components/ui` (Button with CVA variants, accessible `Field`, `Dialog`/`ConfirmDialog`, `DataTable`, `Pagination`, `Badge`, `StatCard`, `BarList`). Tailwind CSS v4 design tokens (navy/slate, emerald = verified, amber = pending, red = security warnings) in `src/app/globals.css`.
- **Reusable action components** (`src/components/actions.tsx`): `ActionButton` and `ReasonActionDialog` take *bound server actions* (e.g. `decideMembership.bind(null, id, true)`), so most moderation and approval buttons need no bespoke client code.

## Backend

| Layer | Location | Responsibility |
| --- | --- | --- |
| Proxy | `src/proxy.ts` | Per-request CSP nonce; refreshes the Supabase session cookie; early redirect of anonymous `/app` requests |
| Session | `src/server/auth.ts` | `getSession()` validates the token with Supabase Auth (`getUser`) and loads the role from `profiles` (never from client claims) |
| Errors | `src/server/errors.ts` | `runAction` wrapper, `ActionResult` type, mapping of database error codes (`OT401…OT429`) to safe messages |
| Server actions | `src/server/actions/*.ts` | Auth, offers, consent/compensation, company, fraud/moderation, notifications |
| Route handlers | `src/app/api/**` | Multipart uploads (documents, evidence, company documents), 60-second signed file links, processing status, notifications |
| Uploads | `src/server/uploads.ts` | Same-origin check, size limit, type/extension/magic-byte/integrity validation, SHA-256, private storage, cleanup on failure |
| Pipeline | `src/server/pipeline/*` | Async document processing and analysis |
| OCR | `src/server/ocr/providers.ts` | Provider interface; PDF text layer (`unpdf`) and Tesseract (bundled English data); explicit "not configured" state |

### Why no Supabase Edge Functions

The specification lists Edge Functions as an option. Document processing needs Node.js libraries (pdf.js via `unpdf`, Tesseract WASM with local language data), so it runs in the Next.js Node.js runtime using `after()` to continue after the upload response. Consent expiry needs no scheduled job because expiry is evaluated on every access inside `access_shared_compensation`. No Edge Function is therefore deployed; this is a deliberate choice, not an omission.

## Database

PostgreSQL schema in `supabase/migrations` (11 files, applied in order):

| Area | Tables |
| --- | --- |
| Identity | `profiles` (1:1 with `auth.users`, role, status) |
| Companies | `companies`, `company_members`, `company_verification_requests`, `offer_references` |
| Documents | `offer_documents`, `extracted_offer_details` (versioned), `document_fingerprints`, view `current_offer_details` |
| Verification | `verification_requests`, `verification_results` (automated), `verification_evidence` (authoritative) |
| Compensation & consent | `compensation_records`, `consent_requests`, `consent_permissions`, `compensation_access_logs` |
| Fraud | `fraud_reports`, `fraud_evidence`, `fraud_investigations`, `fraud_registry`, `fraud_appeals` |
| Platform | `notifications`, `audit_logs`, `rate_limits` |

All 21 required tables exist, plus `offer_references` (company-issued references) and `rate_limits`. UUID primary keys, foreign keys, unique and check constraints, partial unique indexes (e.g. one pending request per pair), and indexes on candidate/company IDs, hashes, references, statuses, expiry, case numbers and timestamps. Enumerations model every status.

State machines are enforced by triggers for every writer, including the service role:
- `offer_documents.verification_status` — `private.verification_transition_allowed` (e.g. `rejected` is terminal, `verified` can only become `rejected`).
- `fraud_reports.status` — `private.fraud_transition_allowed`.
- `fraud_registry` inserts require the report to be `substantiated`.
- `audit_logs` rejects UPDATE, DELETE and TRUNCATE.

TypeScript mirrors of the two transition tables (`src/lib/domain/*`) drive the UI, and database tests assert both definitions are identical for every pair of states.

## Storage

Three private buckets (`offer-documents`, `fraud-evidence`, `company-documents`; 10 MiB; PDF/PNG/JPEG). Objects are written only by the server with the service role after validation and hashing, into owner-scoped paths (`<user>/<doc>.pdf`, `<case>/<evidence>.png`, `<company>/<file>.pdf`). Reads are authorised by a single `storage.objects` policy that resolves the owning database record (`private.can_read_storage_object`). Users receive 60-second signed URLs from `/api/files/<kind>/<id>`, which performs both the RLS record lookup and the URL signing as the user.

## Verification engine

```mermaid
sequenceDiagram
  participant C as Candidate
  participant R as /api/documents
  participant DB as PostgreSQL
  participant S as Storage
  participant P as Pipeline (after response)
  C->>R: multipart upload
  R->>R: authenticate, rate-limit, validate type/extension/magic bytes/integrity
  R->>R: SHA-256
  R->>S: store privately (service role)
  R->>DB: register_offer_document → exact duplicate check, audit
  R-->>C: 201 + duplicate summary
  P->>DB: start_document_processing
  P->>S: download
  P->>P: OCR / PDF text → parse fields → MinHash + LSH bands
  P->>DB: record_document_extraction (no raw text stored)
  P->>DB: get_analysis_context (matches, company, reference, registry, verified domains)
  P->>P: analyzeOffer (37 rules) → findings, score, level
  P->>DB: record_document_analysis → status pending/flagged, notify
```

1. **Fingerprinting** — SHA-256 of the exact bytes (server-side, Web Crypto), SHA-256 of normalised text, a 64-value MinHash signature of word 3-shingles (digits removed so one template with different figures still matches) and 16 LSH band keys (GIN-indexed).
2. **Duplicate detection** (`get_document_matches`): level 1–3 exact matches on SHA-256 (same account → informational, other account → high); same normalised text; level 4 similar content via LSH candidates and signature similarity; shared offer reference. Each match reports same candidate / company / reference and whether compensation differs. Identifiers of other users' documents are never returned. Candidate sets are capped (50–200 per type) so a very common template cannot make matching unbounded.
3. **Extraction** — OCR provider abstraction (`OcrProvider`), then rules-based parsing of 14 fields (`parse-offer-text.ts`) with Indian and international number/date formats. Extraction is versioned; candidate corrections create new versions; corrections that move key values are themselves flagged (COR-001).
4. **Rules engine** — `src/lib/domain/risk/` is pure TypeScript: a rule catalogue (ID, category, severity, title, recommendation) and rule functions for duplicates, compensation, dates, issuer domain (free webmail, mismatch with the verified domain, look-alike/homoglyph domains), company status and registry hits, company offer references, document metadata (editing tools, modification after creation, signature present, low confidence, missing fields, name mismatch) and company disputes. Each finding carries rule ID, description, severity, evidence reference, detection time and next step. Score = severity weights (high 35, medium 15, low 5, info 0, capped at 100); any high finding or score ≥ 60 → HIGH, ≥ 15 → MEDIUM, else LOW.
5. **Authoritative verification** — only `respond_to_verification_request` by an administrator of a *verified* company can set VERIFIED (or FLAGGED on dispute). The confirmation is stored as `verification_evidence` with the confirmed fields, the document SHA-256 at that moment and a public confirmation code. Moderators can reject, keep flagged or clear a flag (`moderate_document`), never verify. Automated analysis never overrides VERIFIED or REJECTED.

## Consent workflow

```mermaid
sequenceDiagram
  participant H as HR (member of verified company)
  participant DB as PostgreSQL
  participant C as Candidate
  H->>DB: create_consent_request(company, email, fields, purpose, days)
  DB-->>C: notification (HR name, company, purpose)
  C->>DB: respond_to_consent_request(fields ⊆ requested, days ≤ requested, record)
  DB->>DB: consent_permissions (granted_fields, expires_at), audit
  H->>DB: access_shared_compensation(permission)
  DB->>DB: check grantee, active membership, revoked, expired
  DB->>DB: compensation_access_logs (granted or denied_*)
  DB-->>H: only granted fields | {status: denied, reason}
  C->>DB: revoke_consent_permission
```

HR has no SELECT policy on `compensation_records`; the only path to compensation is `access_shared_compensation`, which re-checks authorisation on every call, filters to granted fields, and logs denials as well as grants (it returns a denial object rather than raising, so the log entry is committed). Leaving the company ends access (purpose limitation).

## Fraud investigation workflow

`submitted → under_review → (additional_evidence_required ↔ under_review) → substantiated | unsubstantiated | inconclusive → appealed → … → closed`.

- Reports are allegations; reporters attach evidence (validated, fingerprinted, private).
- Moderators assign, request evidence, add internal or party-visible notes, and record decisions with mandatory reasons (≥ 20 characters). Substantiation requires evidence on file.
- Companies concerned see the allegation (not the reporter) once review starts, and can respond.
- Only substantiated cases can be published (`publish_registry_entry`, plus a trigger); entries carry evidence fingerprints, decision, reviewer reference and appeal status, and pass a personal-data guard (no emails/phone numbers).
- Reporters can appeal unsubstantiated/inconclusive outcomes, the affected company can appeal substantiated ones. Appeals must be decided by a different moderator; an overturned finding withdraws the registry entry.

## Efficiency measures

- Hot queries are index-backed and measured under RLS on 20,000 documents (see [TESTING.md](TESTING.md#performance-measurements)).
- RLS policies wrap `auth.uid()` and role helpers in `(select …)` so they are evaluated once per statement; the moderator document policy is written set-based so it can use indexes.
- Dashboard metrics come from one RPC each (`get_admin_metrics`, `get_company_metrics`, `get_my_metrics`), not many round trips; page data loads in parallel (`Promise.all`).
- Server-side pagination everywhere; searches use indexed `ilike` (trigram indexes on company names and registry references).
- OCR runs after the upload response (`after()`); the UI polls a lightweight status endpoint and refreshes once.
- Client JavaScript is limited to interactive components; data-fetching and toast providers load only inside the authenticated app.
