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
