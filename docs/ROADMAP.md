# Roadmap

This roadmap tracks intended work. Checkboxes are not marked complete until verified.

## Phase 0 — Repository bootstrap

- [x] Confirm repository ownership and access.
- [x] Establish planning documentation baseline.
- [ ] Add initial application/package scaffold.
- [ ] Add contribution and development instructions.
- [ ] Add CI checks for formatting, linting, and type checking.

## Phase 1 — Database foundation

- [ ] Finalize schema and constraints.
- [ ] Create versioned local migrations.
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
