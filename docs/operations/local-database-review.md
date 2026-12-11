# Local Database Migration Review

This workflow is local-only. Do not point the CLI at the hosted Supabase project and do not run `supabase db push` against any hosted target.

## Available checks

1. Install the pinned Node.js version (Node 22 or later).
2. Run `npm run db:check` for static schema-contract checks. This verifies expected table/RLS/policy/grant/trigger/index/evidence patterns; it is not a PostgreSQL parser.
3. Once Docker and a pinned Supabase CLI are available, initialize or use the local Supabase stack and run the migration against that disposable local database only.
4. Inspect the resulting schema, then test owner isolation, append-only behavior, foreign-key ownership, event idempotency, sequence concurrency, and search-index rebuild. The migration grants service_role only SELECT/INSERT on messages; the immutability trigger is also retained as a second guard.
5. Record the exact CLI/PostgreSQL versions and test output before considering the migration validated.

## Environment boundary

- Allowed: static checks against repository files; disposable local PostgreSQL/Supabase containers.
- Not allowed in this phase: `mcp__Supabase__apply_migration`, `mcp__Supabase__execute_sql`, `supabase db push` to a hosted project, branch merge, or any hosted schema mutation.
- The service-role key is not needed for the static check and must never be placed in the repository or browser bundle.

## Current limitation

At the time of review, this execution environment has Node.js but no Docker, `psql`, `pg_ctl`, `initdb`, or Supabase CLI. Therefore only the static contract check can be executed here. A successful static check must not be described as a successful PostgreSQL migration.
