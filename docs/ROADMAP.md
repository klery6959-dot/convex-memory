# Roadmap

This roadmap tracks intended work. A task is marked complete only after its implementation is verified. Code committed but not runtime-verified is listed as in progress.

## Phase 0 — Repository bootstrap

- [x] Confirm repository ownership and access.
- [x] Establish planning documentation baseline.
- [x] Add initial application/package scaffold.
- [x] Add contribution and development instructions.
- [x] Add CI checks for type checking and dashboard build.

## Phase 1 — Database foundation

- [x] Draft six-table schema, constraints, indexes, and owner-scoped RLS design in repository.
- [x] Add static migration contract-check script and npm command.
- [x] Add versioned migration SQL and apply it successfully to disposable local PostgreSQL 17 through Supabase CLI v3.6.0.
- [x] Finalize schema after local PostgreSQL review.
- [x] Add isolated local Supabase CLI configuration and execute pgTAP verification on GitHub Actions local stack (14/14 passed).
- [x] Generate and validate versioned local migrations with pinned Supabase CLI.
- [x] Add RLS policies and verify owner isolation/least-privilege access with pgTAP and live PostgREST integration.
- [x] Verify immutable message storage and SHA-256 generation against PostgreSQL.
- [x] Verify atomic/idempotent batch ingestion and rollback against PostgreSQL RPC.
- [ ] Test backup and restore.

## Phase 2 — Backend and capture

**Verified locally with real Supabase Auth, PostgREST, and PostgreSQL RPC (run 48690107369):**
- Authenticated Supabase user validation for API requests.
- Owner-scoped conversation listing with signed, snapshot-bounded pagination.
- Full-text search over the derived message search index.
- Read-only transcript retrieval with sequence-based pagination.
- Single-message detail retrieval including SHA-256 and source metadata.
- Authenticated capture ingestion endpoint and backend SHA-256 calculation.
- Authenticated capture source registry (list, register, retrieve, update/disable) with owner-scoped access.
- PostgreSQL RPC draft for atomic batch ingestion, event idempotency, and source-message deduplication.
- Backend configuration/health endpoint.

**Remaining:**
- [x] Implement local ChatGPT Data Export adapter v1 with synthetic fixture tests (runtime CI verification pending).
- [ ] Implement edit/delete/checkpoint/snapshot event ingestion.
- [ ] Implement capture status and evidence-backed completeness.
- [ ] Implement integrity verification.
- [x] Implement message detail/transcript retrieval (code committed; runtime verification pending).

## Phase 3 — Dashboard

**In progress (committed, runtime verification pending):**
- Interactive application shell and navigation.
- Supabase email-link sign-in and sign-out.
- Conversation listing and pagination UI.
- Full-text search interface.
- Read-only transcript viewer with message detail panel (code committed; runtime verification pending).

**Remaining:**
- [ ] Build Capture Monitor.
- [ ] Build Integrity and Sources views.
- [ ] Complete responsive and accessibility review.

## Phase 4 — MCP and release readiness

- [ ] Validate MCP Streamable HTTP compatibility.
- [ ] Implement the v1 MCP tool contracts.
- [ ] Complete security and integration tests.
- [ ] Configure staging.
- [ ] Review operational and incident procedures.
- [ ] Obtain explicit approval before production deployment.

## Status vocabulary

- **Planned:** not started.
- **In progress:** implementation has begun or code is committed but not runtime-verified.
- **Verified:** tested with recorded evidence.
- **Blocked:** waiting on a dependency or decision.


## Phase 2 — Capture HTTP API verification

- [x] Add Node.js handler-level contract tests for Source Registry and Capture Ingestion.
- [x] Cover owner derivation, owner-scoped queries, JWT/service-role separation, credential metadata rejection, and PATCH allow-list.
- [x] Cover exact message-content preservation and backend SHA-256 generation.
- [x] Cover HTTP status mapping for new ingestion, duplicate events, and idempotency conflicts.
- [x] Add the HTTP handler suite to CI.
- [x] Execute the suite successfully in GitHub Actions: 9 tests passed, 0 failed (run 104; commit `2919c086387f1eb76a87a485c784668c2c701f3861a4fc8fd4199aadccb20250`).
- [x] Follow with live local Supabase/PostgreSQL HTTP integration: 5 tests passed, 0 failed (run 48690107369).


### CI verification result — 2026-12-11

GitHub Actions run 104 completed successfully. The run passed core, dashboard, and backend TypeScript checks; Database Foundation, Capture Ingestion, and Source Registry static contract checks; all 9 Capture HTTP handler tests (0 failures); and the Vite dashboard production build. This validates handler behavior against mocked Supabase HTTP responses only. Live PostgreSQL/RLS/RPC and deployed Netlify integration remain pending.


## Phase — Local Supabase integration and dependency security

- [x] Add an isolated GitHub Actions workflow using Supabase CLI v3.6.0 and a disposable local PostgreSQL 17 stack.
- [x] Apply the repository migration set locally; migration reset completed successfully.
- [x] Execute pgTAP: 14/14 assertions passed, 0 failures (run 48687953995).
- [x] Correct partial-index conflict inference in conversation upsert.
- [x] Revoke inherited/default table privileges before granting explicit least-privilege access.
- [x] Upgrade vulnerable Netlify Functions dependency to 7.0.0 and add pinned Node 22 type definitions.
- [x] npm audit reports 0 vulnerabilities (0 critical/high/moderate/low) in run 48690107369.
- [x] Add real Auth/PostgREST/RPC integration tests for owner isolation, exact content and SHA-256, idempotency, conflict handling, atomic rollback, and disabled sources.
- [x] Correct Supabase CLI v3 environment export syntax and validate config before stack startup.
- [x] Complete local stack + real HTTP integration workflow: pgTAP 14/14 and HTTP integration 5/5 passed, 0 failures (run 48690107369).


### Verified local integration — 2026-12-11

Workflow [48690107369](https://github.com/klery6959-dot/convex-memory/actions/runs/48690107369) completed successfully:
- Supabase local stack started, migrations applied, and stack stopped.
- pgTAP: 14 passed, 0 failed.
- Real HTTP integration against local Auth, PostgREST, and PostgreSQL RPC: 5 passed, 0 failed.
- npm audit: 0 vulnerabilities across all severities.
- Standard CI run 48690107351 also completed successfully.

Coverage includes authenticated two-user owner isolation, Source Registry creation/read/update, exact Unicode/whitespace preservation, SHA-256 verification, event idempotency, changed-payload conflict, atomic rollback, and disabled-source rejection. Hosted Supabase and deployments were not touched.


## Phase 2 — First authorized source adapter

- [x] Select user-provided ChatGPT Data Export as the first adapter; reject scraping/session-token extraction and undocumented account APIs.
- [x] Add a file-only adapter interface and parser for extracted conversation JSON files.
- [x] Preserve source message IDs, timestamps, node/branch metadata, and original text-part boundaries.
- [x] Add explicit diagnostics for unsupported multimodal message content.
- [x] Build deterministic snapshot event IDs and batches capped at 100 messages without network side effects.
- [x] Add synthetic fixture tests and include adapter tests in CI.
- [ ] Verify adapter tests and TypeScript checks in GitHub Actions.
- [x] Add local-only ChatGPT export review UI with file selection, preview, diagnostics, and a non-transmitting review confirmation (CI type-check/build passed; manual browser acceptance pending).\n- [x] Add a separate explicit ingestion-confirmation UI and sequential sender after preview review (runtime CI verification pending).
- [ ] Evaluate ZIP extraction separately; no personal export has been connected or used.


## Phase 2 — Local import review UI

- [x] Add Local Import dashboard module for the ChatGPT export adapter.
- [x] Read selected extracted JSON files with the browser File API only.
- [x] Enforce 50 MiB per-file and 200 MiB per-review selection limits.
- [x] Show file summary, conversation/message counts, skipped content, conversation preview, and parser diagnostics.
- [x] Keep completeness visibly marked as unknown and explain parser/export limitations.
- [x] Add acknowledgement and review confirmation that does not trigger ingestion or any API call.
- [x] Validate TypeScript, adapter tests, HTTP tests, and dashboard production build in CI run 48700273500.
- [ ] Perform manual browser acceptance testing with synthetic JSON only.
- [ ] Implement a separate, explicit ingestion confirmation and sequential batch sender.

## Phase 2 — Explicit ingestion confirmation and sequential sender

- [x] Load only existing enabled `export_import` source records; require a valid registered UUID and never auto-register.
- [x] Build deterministic batches capped at 100 messages and show exact transmission totals before sending.
- [x] Require a separate final acknowledgement and explicit send action after local review confirmation.
- [x] Send batches sequentially and stop after an HTTP failure or unknown network outcome.
- [x] Track per-batch pending/sending/succeeded/failed/unknown states.
- [x] Retry failed or unknown batches with the same deterministic external event ID and unchanged request payload.
- [ ] Verify dashboard type-check/build and synthetic test suites in GitHub Actions.
- [ ] Complete manual browser acceptance testing using synthetic JSON only.
## Phase 2 — Sequential sender automated verification

- [x] Extract sequential orchestration into a pure, injectable core module.
- [x] Test strict ordering and single-request concurrency with a synthetic transport.
- [x] Test stop-on-HTTP-failure behavior.
- [x] Test retry with the identical request object and external event ID.
- [x] Test duplicate response classification as success.
- [x] Test unknown network outcomes, sequence stop, and same-event retry before continuing.
- [x] Add the sender suite to the standard GitHub Actions validation workflow.
- [x] Confirm GitHub Actions type-check, dashboard build and sender test suite pass (run `48704167754`).
- [ ] Complete manual browser acceptance testing using synthetic JSON only.

## Feature branch — email/password and MCP foundation

**Branch:** `feature/email-password-mcp-github-ci`

- [x] Replace email-link sign-in UI with email/password authentication.
- [x] Add password reset request and recovery password update flow.
- [x] Preserve Supabase session persistence and token refresh settings.
- [x] Add an OAuth consent route using Supabase Auth consent methods.
- [x] Add a stateless Streamable HTTP MCP endpoint with four read-only tools.
- [x] Add OAuth Protected Resource Metadata and `WWW-Authenticate` challenge.
- [x] Add bounded MCP request and tool inputs; reject untrusted browser origins.
- [x] Add MCP boundary tests for metadata, missing/invalid bearer tokens, and rejected origins.
- [ ] Verify GitHub Actions typecheck, all regression suites, MCP tests, and production build.
- [ ] Verify two-user MCP data isolation against the local Supabase stack.
- [ ] Complete a full OAuth authorization-code + PKCE client test.
- [ ] Configure hosted Supabase OAuth Server settings after review.
- [ ] Add and verify distributed edge-level rate limiting before production.
- [ ] Complete browser acceptance testing for password recovery and OAuth consent.
- [ ] Review all original dashboard features for regression.
- [ ] Obtain explicit approval before production deployment.

This feature branch is not yet considered release-ready. Items remain unchecked until CI or integration evidence confirms them.
