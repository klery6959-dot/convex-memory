# Local PostgreSQL preparation and verification

**Scope:** local development only. These steps must not link to, migrate, or deploy to the hosted Supabase project.

## Current workspace capability

The development container currently has Node.js 22 and npm 10, but it does not have Docker, Podman, Supabase CLI, PostgreSQL server/client binaries, or a Docker-compatible socket. Network DNS access to npm is unavailable. Therefore the local PostgreSQL stack cannot be started from this workspace yet.

The repository now contains:

- \`supabase/config.toml\` — isolated local project configuration, with local API/Auth/Studio/Postgres ports.
- \`supabase/tests/20261211_capture_registry_ingestion.test.sql\` — pgTAP checks for source RLS/privileges, stable source identity, event retry idempotency, SHA-256 validation, atomic rollback, message immutability, and whitespace preservation.

## Prerequisites on a machine with local container runtime

1. Install Docker Desktop, Podman, or another Docker API-compatible runtime.
2. Install the Supabase CLI and verify its version with \`supabase --version\`.
3. Use the CLI v3 local-default behavior. Do not pass \`--remote\`; do not run \`supabase link\` for this local validation.
4. Clone this repository and run commands from its root directory.

Supabase CLI v3 targets the local stack by default. Hosted database commands require an explicit \`--remote\` target; this workflow does not use that flag.

## Local-only commands

\`\`\`bash
supabase --version
supabase --help
supabase start
supabase db reset
supabase status
supabase test db
\`\`\`

The local configuration uses:

- PostgreSQL: \`127.0.0.1:54322\`
- Supabase API: \`http://127.0.0.1:54321\`
- Studio: \`http://127.0.0.1:54323\`

On first start, the CLI downloads the required container images and starts the local services. Run the local-only db reset command to recreate the disposable local database from the repository migrations, then run the pgTAP suite. The tests use synthetic local identities and content only.

If a local migration fails, inspect the reported SQL error, correct the repository migration, and repeat the local test. Do not use any remote/hosted command as a workaround.

## Verification coverage

The pgTAP suite checks:

- RLS is enabled on \`capture_sources\`.
- \`authenticated\` has no direct INSERT or UPDATE privilege on source rows.
- \`service_role\` can update \`display_name\` but cannot mutate \`source_key\`.
- An authenticated owner sees only their own source rows.
- A valid ingestion stores the original message.
- Re-delivery of an identical event is idempotent.
- A bad SHA-256 in a later message aborts the batch and rolls back the event, conversation, and earlier valid message.
- Stored messages reject UPDATE.
- Original whitespace is preserved.

This suite does not yet exercise the Netlify HTTP handlers end-to-end. That requires a running local Supabase Auth/API stack and a local Netlify Functions runtime with test credentials. It also does not prove concurrent sequence allocation; a separate multi-connection test is still required.

## Safety boundary

- Do not use the hosted project ID or hosted database URL in this local workflow.
- Do not place hosted credentials in local test files.
- Do not run \`supabase db push --remote\`, \`supabase db reset --remote\`, \`supabase functions deploy\`, or Netlify deployment commands.
- A local \`supabase db reset\` is destructive to the local database only; use it only when intentionally rebuilding disposable local test data.
