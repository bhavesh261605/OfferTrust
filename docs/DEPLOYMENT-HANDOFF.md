# Continue OfferTrust deployment

User request: connect Supabase to the existing OfferTrust project, publish a PUBLIC GitHub repository, return both links, and test the complete live application. These actions are authorized. Do not create a duplicate Vercel project or deploy a replacement starter.

## Source and existing deployment

- Deliverable source: C:\Users\acer\Documents\Codex\2026-11-29\c\outputs\OfferTrust
- Working source with installed dependencies: C:\Users\acer\Documents\Codex\2026-11-29\c\work\offertrust
- Public production URL: https://offertrust-phi.vercel.app
- Vercel team: team_D7CuUKZA7cSng6gC16ULluUZ (bhavesh261605)
- Vercel project: prj_secPoTJEhf48PXR2crX7BKIu0hZI (offertrust)
- Current READY deployment: dpl_AyaxsbgpFtB9Wwe6V6oWhLNcjt2E
- Deployed through Vercel API source files, Node 24.x, Next.js, npm ci, npm run build. No Git repository is connected yet.
- Supabase is NOT configured. No Supabase project was created or modified by the prior chat. GitHub repository was NOT created.

## Connection blocker

The prior chat confirmed Supabase and GitHub plugins installed, and the user states both accounts are connected. However, neither plugin exposed any tools in that existing chat, even after new messages. Vercel tools work and team authorization succeeded. Official guidance at https://learn.chatgpt.com/docs/plugins says to start a new chat after plugin installation. Discover the newly available tools before asking the user to reconnect again.

Browser fallback previously failed automatic approval review due to the user's usage limit, not an unsafe-action finding. Git Credential Manager has no authenticated GitHub account and no GH_TOKEN/GITHUB_TOKEN/SUPABASE_ACCESS_TOKEN environment variables were configured. Do not harvest credentials from unrelated files.

## Required work

1. Read applicable Supabase/GitHub/deployment skills and discover authenticated accounts/projects. Select or create the intended OfferTrust Supabase project using the connected account. Obtain approval for any paid plan/cost if required. Preserve unrelated data/projects.
2. Review and apply the 11 ordered migrations in supabase/migrations to the intended project. These include schema, functions, RLS, permissions, private buckets, and audit enforcement. Run advisors and verify policies/grants with actual queries.
3. Configure Supabase Auth site URL and confirmation/recovery redirect/template behavior for https://offertrust-phi.vercel.app. Required production variables: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SITE_URL. Keep secret keys server-side and never publish them or request them in chat. Public-query client was separated from the admin client.
4. Create a public GitHub repo using authenticated user's account. Publish the real source, migrations, tests and docs. Exclude node_modules, .next, .vercel, .env secrets, auth state and private test artifacts. .gitignore has environment/hosting exclusions. Link the existing Vercel project to that repository if supported.
5. Redeploy the existing Vercel project with the connected environment and verify its public production URL. Do not advertise the demo as a connected production backend.
6. Run authenticated workflows with clearly fictional test data on a dedicated test environment if possible: signup/email confirmation, sign-in, upload/private file access, OCR, company verification, consent field filtering/revocation/expiry, investigation/registry/appeals, cross-user denial. Do not enable public moderator access or publish real fraud claims as test data. Use the existing tests/e2e suite, fix failures, and report actual results.
7. Return the verified production website and exact public GitHub URL. State remaining limitations; do not promise perfection.

## Verified baseline

108 unit/component tests, 54 PostgreSQL security/workflow tests (real PostgreSQL with Supabase compatibility shim), 24 desktop/mobile public browser tests passed. Build, TypeScript, lint passed. Public HTTP routes and demo returned 200 with CSP after deployment. Connected Supabase HTTP/Auth/Storage workflows have NOT run yet.

Read START-HERE.md, docs/CURRENT-VALIDATION.md, EVALUATION.md, and docs/deployment-status.json. Original historical reports remain in docs/test-results; current-* reports describe the improved version.

Webpack is used because Turbopack failed on this Windows machine. Demo /demo uses real risk rules and fictional inputs, with explicitly simulated browser-only consent. Auth/session cookies are HttpOnly; upload streams are bounded and origin checks use NEXT_PUBLIC_SITE_URL. The public source has no production keys.
