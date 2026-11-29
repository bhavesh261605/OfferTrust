# Start here

## Explore without an account or database

Use Node.js 24.15 or newer in the 24.x line (see `.nvmrc`). From this folder:

```sh
npm ci
npm run dev
```

Open http://localhost:3000/demo. No keys, Docker or Supabase account are needed for the demo.

Compare the consistent offer, suspicious offer and cross-account duplicate, then expand the evidence. Approve only Total CTC and Job title, inspect the HR view, revoke access, approve again and simulate expiry.

The risk engine is real; inputs are fixed fictional fixtures. Consent is a browser-only simulation with no persistence. Live authentication, uploads, company confirmation and registry publication require the backend below. The demo never bypasses connected-app access controls.

Run `npm run doctor` to check prerequisites. It never prints key values.

## Connect a local backend without a cloud account

Install/start Docker Desktop and install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) so `supabase --version` works in your terminal.

```sh
npm run setup:local
npm run seed
npm run dev
```

The helper starts local Supabase, applies pending migrations and writes local keys to ignored `.env.local`. It refuses to overwrite an existing environment file and never resets a database. The first start downloads Docker images. The helper has not been executed against a Docker/Supabase stack in this revision's environment.

The seed prints a generated password for fictional demo accounts. Follow the role accounts and seven scenarios in README.md. Save that password for authenticated tests, or set `DEMO_PASSWORD` before seeding. Never reuse a personal password.

If `.env.local` exists, preserve it and update required values manually using `.env.example` and CLI status. Never commit it. For hosted Supabase, follow README.md's hosted setup and set `NEXT_PUBLIC_SITE_URL` to the canonical HTTPS origin.

## Verify

```sh
npm run check
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:public
```

Webpack is deliberately used for development and builds: Turbopack crashed on this Windows machine; Webpack passed.

For `npm run test:db`, use a dedicated local PostgreSQL server or the database started by Supabase. Default: `postgres://postgres:postgres@127.0.0.1:54322/postgres`; override with `TEST_DATABASE_URL`. Tests create a uniquely named database and remove it afterward. Remote test servers require explicit `ALLOW_REMOTE_DB_TESTS=true` and must be dedicated to tests.

For authenticated E2E, seed a fresh local backend, set `DEMO_PASSWORD` to the seed password, build, then run `npm run test:e2e -- --project=full-stack`. These tests change fictional records; never run them against production. They still need live Supabase validation. Database tests do not prove the HTTP/Auth/Storage paths.

GitHub Actions in `.github/workflows/quality.yml` runs lint, TypeScript, coverage, PostgreSQL tests, dependency audit, build, and desktop/mobile public browser tests. The workflow has not been executed on GitHub in this revision.

## Judging evidence

Read EVALUATION.md and docs/CURRENT-VALIDATION.md. Files named `current-*` contain this revision's evidence; other logs are retained from the original ZIP. Demo screenshots: docs/demo-desktop.png and docs/demo-mobile.png.
