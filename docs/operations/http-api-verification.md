# HTTP API verification

## Scope

The handler-level suite exercises the Capture Source Registry and Capture Ingestion Netlify Functions through real Request and Response objects while mocking outbound Supabase Auth and Data API HTTP calls.

Run locally with:

    npm run test:http

The suite verifies:

- Authenticated owner identity is derived from the Auth response, not request JSON.
- Source list and detail mutations are explicitly owner-scoped.
- Read requests use the user's JWT; trusted writes use the server-only service-role key.
- Source metadata rejects credential-shaped keys and PATCH fields are allow-listed.
- Ingestion preserves exact decoded message content, including trailing whitespace and newline characters.
- SHA-256 is calculated over exact UTF-8 content and a payload digest is sent to the database RPC.
- Duplicate ingestion results map to HTTP 200; new ingestion maps to HTTP 201.
- Unauthenticated requests stop before a database request.

## Boundaries

These are HTTP handler contract tests, not a substitute for a live Supabase/PostgreSQL integration test. Supabase responses are mocked. The suite does not prove RLS execution, database transaction rollback, RPC permissions, network deployment behavior, or real auth token validity. Those still require the local Supabase stack and later end-to-end tests.

No hosted migration or deployment is part of this test command.


## Latest CI result

On 2026-12-11, GitHub Actions run 104 passed all 9 tests (0 failures). Type checks, static database contract checks, and dashboard build also passed. This is mocked handler-level verification, not live PostgreSQL or deployed API integration.
