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
- [x] Add migration SQL draft to repository (not yet generated/validated with Supabase CLI).
- [ ] Finalize schema after local PostgreSQL review.
- [x] Add isolated local Supabase CLI configuration and pgTAP verification suite (execution blocked by unavailable local container runtime).
- [ ] Generate and validate versioned local migration with pinned Supabase CLI.
- [ ] Add RLS policies and authorization tests.
- [ ] Verify immutable message storage and hash generation against PostgreSQL.
- [ ] Verify atomic/idempotent batch ingestion and rollback.
- [ ] Test backup and restore.

## Phase 2 — Backend and capture

**In progress (committed, runtime verification pending):**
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
- [ ] Implement one authorized source adapter or export importer.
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
- [ ] Follow with live local Supabase/PostgreSQL HTTP integration after the local runtime is available.


### CI verification result — 2026-12-11

GitHub Actions run 104 completed successfully. The run passed core, dashboard, and backend TypeScript checks; Database Foundation, Capture Ingestion, and Source Registry static contract checks; all 9 Capture HTTP handler tests (0 failures); and the Vite dashboard production build. This validates handler behavior against mocked Supabase HTTP responses only. Live PostgreSQL/RLS/RPC and deployed Netlify integration remain pending.


## Phase — Local Supabase integration and dependency security

- [x] Add an isolated GitHub Actions workflow using Supabase CLI v3.6.0 and a disposable local PostgreSQL 17 stack.
- [x] Apply the repository migration set locally; migration reset completed successfully.
- [x] Execute pgTAP: 14/14 assertions passed, 0 failures (run 48687953995).
- [x] Correct partial-index conflict inference in conversation upsert.
- [x] Revoke inherited/default table privileges before granting explicit least-privilege access.
- [x] Upgrade vulnerable Netlify Functions dependency to 7.0.0 and add pinned Node 22 type definitions.
- [x] npm audit reports 0 vulnerabilities (0 critical/high/moderate/low).
- [x] Add real Auth/PostgREST/RPC integration tests for owner isolation, exact content and SHA-256, idempotency, conflict handling, atomic rollback, and disabled sources.
- [x] Correct Supabase CLI v3 environment export syntax and validate config before stack startup.
- [ ] Complete the latest local stack + real HTTP integration workflow; do not mark the HTTP integration suite complete until CI confirms all tests pass.
