# Local Supabase integration verification

## Isolation and safety

The integration workflow runs a disposable Supabase stack on the GitHub-hosted Ubuntu runner. It does not link a Supabase project, use a remote database URL, or read hosted project credentials. Supabase CLI v3.6.0 targets the local stack by default.

The workflow downloads the exact triggering commit snapshot, starts the local stack, applies repository migrations to disposable local PostgreSQL, runs pgTAP, then runs HTTP handler tests against local Auth and PostgREST.

## Coverage

The suite in tests/integration/capture-api.integration.test.mjs verifies:

- Two real local Auth users and signed-in JWT sessions.
- Source Registry owner isolation through actual PostgREST/RLS.
- Real source creation and authenticated reads.
- Actual Capture Ingestion RPC execution.
- Exact Unicode, whitespace and newline preservation.
- Stored SHA-256 verification.
- Event idempotency and changed-payload conflict behavior.
- Atomic transaction rollback when a later message in a batch conflicts.
- Disabled-source rejection.

## Commands

    supabase start
    supabase db reset
    supabase test db
    npm run test:integration

The local Supabase API URL is checked to be loopback-only before requests are made.

## Dependency audit

The separate dependency-audit job runs npm audit, prints a compact vulnerability summary and uploads the full JSON report as a 14-day workflow artifact. The audit is initially report-only; remediation decisions must be based on affected package paths and fixed-version availability, not broad forced upgrades.

## Boundaries

This workflow verifies the real local Supabase/PostgreSQL stack in CI. It does not deploy Netlify functions or change any hosted Supabase project. Hosted migration and deployment remain separate actions requiring explicit approval.


## Verified execution record — 2026-12-11

- Repository migrations were applied successfully to an ephemeral local Supabase/PostgreSQL 17 stack in GitHub Actions.
- The pgTAP suite completed successfully: 14 tests, 0 failures (workflow run 48687953995, commit 891b19ec191acf185ba398e6132044bdbbf6903442074015565ec4b2f8889d54).
- The real HTTP integration suite is committed, and its workflow now exports local keys using the Supabase CLI v3 form: `supabase status -o env` with `api.url`, `auth.anon_key`, and `auth.service_role_key` overrides.
- An earlier attempt used the removed `--env` flag and failed before HTTP tests; the command has been corrected.
- The newest workflow run includes `supabase config validate`; the validation step passed. The full local stack and HTTP integration run is still in progress and must not be reported as passed until its job completes.
- The npm audit after upgrading `@netlify/functions` to 7.0.0 and adding `@types/node` 22.20.7 reported 0 critical, 0 high, 0 moderate, and 0 low vulnerabilities.

The successful pgTAP run proves the repository migrations, least-privilege grants, RLS checks, message immutability, event idempotency, hash validation, and transaction rollback tests execute on PostgreSQL. It does not yet prove the Netlify handler integration tests against local Auth/PostgREST until that final workflow step passes.


## Verified execution record — 2026-12-11 (successful)

Workflow run **48690107369** completed successfully:
- Local Supabase stack started and repository migrations applied to disposable local PostgreSQL.
- pgTAP: **14 tests passed, 0 failures**.
- Real HTTP integration: **5 tests passed, 0 failures** against local Auth, PostgREST, and the ingestion RPC.
- Dependency audit: **0 vulnerabilities** (0 critical, high, moderate, and low).
- The local stack was stopped successfully after the tests.

HTTP assertions confirmed two-user owner isolation, authenticated source creation and reads, exact content preservation and SHA-256, event idempotency and payload-conflict behavior, atomic rollback on a later batch conflict, and disabled-source rejection.

The workflow uses a loopback-only URL guard and a disposable GitHub Actions local stack. No hosted project was linked or modified, and no deployment was run.
