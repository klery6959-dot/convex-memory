# Roadmap

This roadmap tracks intended work. Checkboxes are not marked complete until verified.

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
- [ ] Generate and validate versioned local migration with pinned Supabase CLI.
- [ ] Add RLS policies and authorization tests.
- [ ] Implement immutable message storage and hash generation.
- [ ] Implement atomic/idempotent batch ingestion.
- [ ] Test backup and restore.

## Phase 2 — Backend and capture

- [ ] Implement shared backend services.
- [ ] Implement authenticated ingestion endpoint.
- [ ] Implement one authorized source adapter or export importer.
- [ ] Implement capture status and completeness evidence.
- [ ] Implement cursor-based retrieval and search.
- [ ] Implement integrity verification.

## Phase 3 — Dashboard

- [ ] Build application shell and navigation.
- [ ] Build read-only transcript viewer.
- [ ] Build conversation/message search.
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
- **In progress:** implementation has begun.
- **Verified:** tested with recorded evidence.
- **Blocked:** waiting on a dependency or decision.
