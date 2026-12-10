# Architecture Overview

**Status:** Proposed baseline v1; not implemented.

## System boundaries

The system is planned as a personal archive with three ingress/retrieval surfaces sharing one backend core: Dashboard REST API, MCP Streamable HTTP API (after compatibility testing), and Capture Ingestion API for authorized source adapters.

All surfaces delegate to shared application services. Authorization and owner identity are resolved by the backend from the authenticated session or service credential, never trusted from an AI-supplied owner identifier.

## Planned stack

| Layer | Technology |
|---|---|
| Dashboard | React, Vite, TypeScript, Tailwind CSS |
| Backend | TypeScript, Netlify Functions |
| Database and auth | Supabase PostgreSQL, Supabase Auth |
| MCP | Streamable HTTP, compatibility test required |
| Validation | Zod and JSON Schema |
| Tests | Vitest and Playwright |
| Source control | GitHub monorepo |
| CI/CD | GitHub Actions and Netlify |

## Core principles

- Raw messages are immutable.
- Preserve the exact text received from the source.
- Derived indexes and summaries are rebuildable and separate from raw records.
- Every captured record has source provenance.
- Completeness claims require source evidence.
- All reads and writes are authenticated and owner-scoped.
- Secrets remain server-side.

## Proposed repository layout

```text
apps/dashboard/
netlify/functions/
packages/{backend,capture,core,database,mcp-server,shared}/
supabase/migrations/
tests/{integration,security,ingestion,retrieval}/
docs/{architecture,product,operations,security}/
```

Directories will be added when implementation begins; this document does not claim they already exist.

## Conceptual data flow

1. An authorized adapter receives a source event or explicit user import.
2. The adapter validates the event and maps it to the internal envelope without rewriting message text.
3. The backend authenticates the source, deduplicates by stable source event identity, and persists the event and message atomically.
4. The backend updates capture evidence and derived search data.
5. Authenticated clients retrieve messages through owner-scoped services.
6. Integrity checks recompute hashes and persist verification outcomes.

## Explicit non-goals

- Silent scraping or assumed access to private platform histories.
- Treating an MCP connection as proof of complete history access.
- Storing secrets or personal raw archives in this public Git repository.
- Destructive message editing/deletion tools in v1.
