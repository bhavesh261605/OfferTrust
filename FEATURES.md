# Requirement → feature map

Each challenge requirement mapped to the user-facing feature, the backend implementation, the workflow, the automated tests and the demonstration scenario (see the README "Demo workflow"). "DB test" = `tests/db`, "Unit" = `tests/unit`, "E2E" = `tests/e2e`. E2E suites marked † are written but were not executed in the build environment (see [TESTING.md](TESTING.md#what-was-not-run)).

## 1. Detect fake or duplicate offer letters

| Capability | Feature / UI | Backend | Tests | Scenario |
| --- | --- | --- | --- | --- |
| Secure upload (PDF/PNG/JPEG; MIME, extension, size, integrity, ownership) | *My offers* uploader | `src/app/api/documents/route.ts`, `src/server/uploads.ts`, `src/lib/domain/files.ts`; owner-scoped path checked in `register_offer_document` | Unit `files-and-hashing`; Component `OfferUploader`; E2E public (unauthenticated upload rejected) | 1 |
| Server-side SHA-256 fingerprint, private storage, unique document ID | Fingerprint shown on the offer page | `sha256Hex` (server), `document_fingerprints`, private bucket `offer-documents` | Unit hashing vectors; DB `documents` › fingerprint + audit | 1 |
| L1–3 exact duplicates (same account, cross-account) | "Exact duplicate" alert and DUP-001/DUP-002 findings | `register_offer_document`, `get_document_matches` | DB `documents` › repeated upload, cross-account; Unit risk › duplicate rules; E2E† Scenario 2 | 2 |
| L4 similar documents, identifiers, compensation differences — without accusing templates | DUP-003…DUP-006 findings with explanations | MinHash/LSH (`text-fingerprint.ts`), GIN index, `get_document_matches` | Unit fingerprint + risk (templates stay low risk); DB similarity test | 3 |
| OCR & structured extraction (14 fields), separate from verified data | "Extracted details" with confidence and provider | `OcrProvider` (`pdf-text`, `tesseract`), `parse-offer-text.ts`, `extracted_offer_details` | Unit extraction incl. real PDF and Tesseract runs | 1, 3 |
| Corrections with audit history | "Correct details" dialog, correction history table | `correct_extracted_details` (new version per correction), COR-001 rule | DB `documents` › versions; Unit risk › COR-001 | 3 |
| Explainable rules engine (37 rules, rule ID, description, severity, evidence, time, next step) | Findings list, risk badge | `src/lib/domain/risk/*`, `analyzeDocument`, `record_document_analysis` | Unit `risk-engine` (legit LOW, suspicious HIGH, every category); Component `FindingsList` | 1, 3 |
| Verification states PENDING/PROCESSING/VERIFIED/FLAGGED/REJECTED; automated vs authoritative | Status badges with descriptions; "not proof" notices | `verification_transition_allowed` trigger; analysis can only flag | DB state-machine parity + invalid transition; analysis never overrides | 1, 3 |
| Company confirmation (candidate identity, reference, position, date, compensation if shared), recorded with who/when, verifiable record | *Confirmations* queue and detail; confirmation code; public `/verify/<code>` with local file-hash check | `request_document_verification`, `get_verification_claims`, `respond_to_verification_request`, `verification_evidence`, `lookup_confirmation` | DB Scenario 1, compensation withheld unless shared, dispute → flagged, replay rejected; E2E† Scenario 1 | 1 |
| Company-issued offer references | *Offer references* page | `issue_offer_reference`, `revoke_offer_reference`, REF-001…REF-006 | DB reference check; Unit reference rules | 1 |
| HR offer verification requests | *Reference checks* page | `create_reference_check` → company confirmation | DB HR reference check | — |
| Moderator review of suspicious submissions | *Flagged offers* queue and review | `moderate_document` (reject / keep flagged / clear; cannot verify) | DB suspended/moderator visibility; storage policy | 3, 6 |

## 2. Consent-based sharing of verified compensation

| Capability | Feature / UI | Backend | Tests | Scenario |
| --- | --- | --- | --- | --- |
| Private by default | *Compensation* page ("private by default") | No HR SELECT policy; column grants | DB "HR cannot read compensation records without consent" | 4 |
| HR request with identity, company and purpose | *Compensation access* → New access request | `create_consent_request` (verified-company membership, rate-limited) | DB HR must be approved member | 4 |
| Candidate notification, field selection, duration, approve/reject | Notification; *Sharing & consent* → Review dialog | `respond_to_consent_request` (subset of requested fields, ≤ requested days) | DB unrequested fields / longer duration rejected; Component consent form | 4 |
| Field-level authorisation evaluated on every request | HR *View shared data* | `access_shared_compensation` | DB only approved fields returned; E2E† Scenario 4 | 4 |
| Expiry and revocation block access | *Revoke* button; denial message | `revoke_consent_permission`; expiry check per call | DB expired, revoked, removed-member, other-HR; E2E† Scenario 5 | 5 |
| Consent records, access logs, access history | Permissions table; access history incl. denied attempts | `consent_permissions`, `compensation_access_logs` | DB log assertions | 4, 5 |

## 3. Transparent and accountable ecosystem

| Capability | Feature / UI | Backend | Tests |
| --- | --- | --- | --- |
| Four roles with enforced boundaries | Role-specific navigation and dashboards | Permission matrix, `requirePageSession`, RLS, definer functions | Unit permission matrix; DB isolation suites; E2E† cross-role 404s |
| Company registration and moderator verification (never automatic) | *Company profile*, *Company reviews* | `register_company`, `submit_company_verification`, `review_company_verification` | DB self-verification blocked |
| HR membership managed by company admins | *HR members*, *Company membership* | `request_company_membership`, `decide_company_membership`, `remove_company_member` | DB consent requires approved membership; removal ends access |
| Audit trail of security-relevant actions | *Audit log* (moderators), own events in *Settings* | `private.log_event`, append-only trigger | DB immutability, direct insert blocked |
| Notifications | Bell (polling), *Notifications* page | `notifications`, `private.notify*` | DB privacy of notifications |
| Live dashboards (no hard-coded metrics) | Four dashboards | `get_my_metrics`, `get_company_metrics`, `get_admin_metrics` | DB metrics equal live counts |
| Account suspension policy | *Accounts* page | `set_account_status` (reason required, not self/moderators) | DB suspended users lose access |

## 4. Fraud reporting and verified blacklist

| Capability | Feature / UI | Backend | Tests | Scenario |
| --- | --- | --- | --- | --- |
| Reports with case ID, reporter, entity type/reference, category, description, status | *Fraud reports* → New report (prefilled from a flagged offer) | `submit_fraud_report` (case numbers `OT-YYYY-NNNNNN`) | DB case number, visibility | 3, 6 |
| Secure evidence uploads | Evidence uploader | `/api/cases/[id]/evidence`, `register_fraud_evidence`, bucket `fraud-evidence` | DB only reporter/moderator; E2E† Scenario 6 | 6 |
| Investigation statuses and moderator actions (inspect, request evidence, findings with reasons, assign, update, appeals) | *Investigations* workspace | `assign_fraud_case`, `transition_fraud_case`, `add_case_note`, `fraud_transition_allowed` | DB investigation flow, reasons required, evidence required, invalid transitions, parity | 6 |
| Right to respond | *Cases about us* (reporter identity hidden) | `get_company_cases`, `respond_to_fraud_case` | DB party response visible to reporter, internal notes hidden | 6 |
| Controlled registry of substantiated findings only, with evidence references, timestamps, reviewer, decision, appeal status | Public `/registry` and entry pages; *Registry management* | `publish_registry_entry`, trigger `enforce_registry_substantiated`, personal-data guard | DB substantiated-only (also for service role), PII guard, anonymous read | 7 |
| Allegations vs findings distinguished | Reports labelled as allegations; registry shows only substantiated | RLS: reports private, registry public only when published/under appeal | DB visibility tests | 6, 7 |
| Correction and appeal | Correct / withdraw entries; appeal dialogs for reporters and companies | `correct_registry_entry`, `withdraw_registry_entry`, `submit_fraud_appeal`, `decide_fraud_appeal` (different moderator) | DB appeal flow and withdrawal | 7 |
