# Current validation — 29 November 2026

This revision was verified locally on Windows, using Node 24.14.0, Next.js 16.4.6 with Webpack, installed Chrome, and a temporary loopback-only PostgreSQL 15.20 instance. For reproducible development use Node 24.15+ as recommended in .nvmrc: the installed Node was below jsdom 31's declared minimum in the 24.x line, although the tests passed.

## Results

| Check | Result | Evidence |
| --- | --- | --- |
| Unit/component/real OCR and security regressions | 108 passed | test-results/current-unit.txt |
| Database security/workflows | 54 passed | test-results/current-database.txt |
| Desktop/mobile public browser tests | 24 passed | test-results/current-public.txt and current-public.json |
| Production build | Passed, including TypeScript | test-results/current-build.txt |
| Standalone TypeScript | Passed | test-results/current-typecheck.txt |
| ESLint | Passed with no errors/warnings | test-results/current-lint.txt |
| Production npm audit | 0 reported vulnerabilities | test-results/current-audit.json |
| Unconfigured registry and confirmation lookup | HTTP 200 with explicit service-unavailable message; never a clean/verified result | Direct HTTP checks of /registry and /verify/OTC-1234567890ABCDEF |

Total: 186 tests passed across the three suites. The database used the Supabase compatibility shim and real PostgreSQL, not live Supabase Auth, PostgREST or Storage.

Coverage for the configured domain/pipeline scope: 90.14% statements/lines, 84.94% branches, 89.24% functions. It is not whole-application coverage. Browser coverage is not merged into Vitest. CI gates: 90% statements/lines, 80% branches, 85% functions. See test-results/current-coverage.json.

Browser axe checks reported no WCAG 2.0/2.1/2.2 A/AA violations in the tested public states. This does not certify complete WCAG conformance. Demo interaction tests cover scenario switching, hidden unapproved fields, revocation, expiry and horizontal-overflow checks. Desktop/mobile screenshots were visually inspected.

## Material improvements

- A no-account demo uses the existing rule engine on fictional cases and demonstrates consent choices with clear simulation labels.
- Multipart streams are size-bounded before parsing, including absent or false Content-Length; oversized streams are cancelled.
- Upload origins compare scheme, hostname and port against a canonical origin; spoofed forwarded-host headers cannot change it.
- Session cookies explicitly use HttpOnly and SameSite=Lax, with Secure for HTTPS/production except explicit local HTTP development. Redirects preserve refreshed cookies and nonce CSP.
- Anonymous pages avoid unnecessary Supabase Auth calls; unauthenticated APIs return authorization errors without requiring backend configuration.
- User-scoped Supabase queries no longer require the service-role secret. Missing backend configuration returns clear UI/action messages.
- Database tests use unique database names, reject remote targets by default and clean up after successful setup/test execution.
- The cross-user browser test creates its own document instead of relying on another test file having run first.
- Added preflight/local setup helpers, a CI workflow, coverage gates, and a judging evidence matrix.

## Not verified or not implemented

Live Supabase Auth/API/Storage flows, the seed script, setup:local, authenticated browser scenarios, and the GitHub Actions workflow were not executed here. Docker and Supabase CLI were unavailable; no hosted project was connected. Before submission as a fully connected application, run those flows using START-HERE.md.

Malware scanning, cryptographic PDF signature validation, scanned-PDF rasterisation/OCR, self-service data export/deletion, distributed processing recovery and manual screen-reader testing remain outside this revision. The original performance benchmark files are historical and were not rerun.

## Sources for setup

Local setup follows the Supabase CLI status/migration interfaces. References: https://supabase.com/docs/reference/cli/introduction and https://supabase.com/docs/guides/local-development/cli/getting-started . The local helper supports either a flat status JSON map or an env object and refuses non-local API URLs or overwriting existing configuration.
