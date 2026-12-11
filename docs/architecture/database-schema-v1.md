# Database Foundation v1

Status: schema design and migration draft prepared in GitHub. Not applied to Supabase. Not yet validated by PostgreSQL execution.

## Decisions

- Six tables: conversations, capture_sources, messages, capture_events, integrity_checks, message_search.
- All six tables live in exposed schema public, and all six have RLS enabled.
- Every row is owner-scoped with owner_id; read policies compare it to (select auth.uid()). The authenticated client is read-only; trusted backend services perform all writes after validating the user session and deriving owner_id server-side.
- Child tables use composite foreign keys including owner_id so cross-owner references cannot be formed accidentally.
- Original message text is stored only in messages.content. Search table stores a tsvector, not a second copy of message text.
- Messages are append-only: UPDATE and DELETE are rejected by a trigger, including privileged API roles. Exceptional maintenance requires a separately reviewed migration that explicitly removes the trigger.
- SHA-256 is computed by the trusted ingestion backend over the exact received UTF-8 content bytes. No SQL trigger silently rewrites or normalizes content.
- Completeness is one of complete | partial | unknown; the evidence object is retained alongside the status. A database CHECK requires complete rows to carry evidence_type (source_manifest or source_checkpoint) and a non-empty source_reference. The backend must still validate that the referenced evidence is authentic and sufficient.
- Capture event idempotency is keyed by (owner, source, external event ID), where the external ID exists.
- Sequence uniqueness is enforced per owner and conversation. Transactional sequence allocation remains a backend transaction requirement; a plain sequence read followed by insert is not safe under concurrency.
- Search index is rebuildable and can be regenerated from immutable messages.

## Table responsibilities

| Table | Purpose | Mutability |
|---|---|---|
| conversations | Conversation identity, timestamps, source reference, completeness evidence | Backend insert/read; selected metadata and completeness fields may be updated by backend |
| capture_sources | Authorized adapter identity, adapter version and cursor | Backend insert/read; cursor and operational status fields may be updated by backend |
| messages | Original role/content, source timestamps, order and content digest | Append-only |
| capture_events | Event receipt, deduplication key, event type and payload digest | Append-only |
| integrity_checks | Persisted per-message digest verification outcomes | Append-only |
| message_search | Derived full-text search vectors | Backend rebuild/update only; owner read-only |

## Constraints and indexes

- UUID primary keys; gen_random_uuid() defaults.
- Foreign keys to auth.users(id) use RESTRICT to prevent silent archive loss if an account deletion is attempted.
- Composite owner-aware foreign keys connect messages to conversations, events to sources/conversations, integrity checks to messages, and search rows to messages.
- Unique message sequence per conversation.
- Partial unique indexes for source IDs and external event IDs.
- Owner/time indexes support conversation lists, capture monitor and integrity history.
- GIN index supports PostgreSQL full-text search over tsvector.
- JSON metadata/evidence columns must be JSON objects, not arbitrary arrays/scalars.

## RLS matrix

| Table | authenticated SELECT | authenticated INSERT | UPDATE/DELETE |
|---|---:|---:|---|
| conversations | own rows | denied | denied to client; backend may update selected operational fields |
| capture_sources | own rows | denied | denied to client; backend may update cursor/status fields |
| messages | own rows | denied | denied by grants, RLS and immutable trigger |
| capture_events | own rows | denied | denied |
| integrity_checks | own rows | denied | denied |
| message_search | own rows | denied to client | denied to client; trusted backend only |

The client receives SELECT-only grants on all six tables. There are no authenticated INSERT policies. The service_role receives explicit server-side grants: SELECT/INSERT across operational tables, narrowly scoped UPDATE columns for conversations and capture_sources, and rebuild permissions on message_search. It receives no UPDATE or DELETE privilege on messages. The trusted backend must derive owner identity from the validated authenticated session. It must not accept an AI-supplied owner ID as authority. If it uses a service-role/secret key, that key bypasses RLS and must remain server-only; backend authorization and owner derivation are still mandatory.

## Important operational caveats

1. New Supabase projects no longer automatically expose new public tables through the Data API. Table grants and Data API exposure are separate controls. Enable only the intended API exposure after reviewing the project's Data API settings.
2. Do not expose service-role or secret keys in the browser. Server-side writes bypass RLS when using the service role, so the backend must enforce authorization and derive owner_id itself.
3. Search vectors use PostgreSQL's simple configuration as a baseline. Multilingual search quality (including CJK) needs separate evaluation before selecting an extension or tokenizer.
4. Exact preservation means the backend stores the exact decoded text it received without trimming or Unicode normalization. PostgreSQL text is not a byte-for-byte archive of the original transport envelope; the digest contract is over the UTF-8 bytes supplied to ingestion.
5. The v1 schema does not yet implement atomic batch ingestion, transactional sequence allocation, a conversation-level integrity rollup, or capture completeness reconciliation. Those belong in backend transactions/functions and tests. Integrity-check status is constrained to match the expected/observed digest comparison.
6. No destructive API is included.

## Review checklist before any hosted migration

- [ ] Run the migration against a disposable local PostgreSQL/Supabase stack; never use the hosted project for this stage.
- [ ] Run the repository static contract check with npm run db:check.
- [ ] Confirm trigger behavior for UPDATE/DELETE using authenticated and service-role test sessions.
- [ ] Test cross-owner reads and inserts for every table.
- [ ] Test composite foreign keys reject cross-owner references.
- [ ] Test idempotent event insertion and concurrent sequence allocation.
- [ ] Test full-text search and rebuild of message_search.
- [ ] Confirm Data API exposure settings and grants are intentionally configured.
- [ ] Run Supabase security/performance advisors.
- [ ] Review backup and restore procedure.
- [ ] Obtain explicit approval before applying to hosted convex-memory-dev.

## Migration provenance

The Supabase CLI is not available through the connected repository tools in this session, so the migration filename follows the timestamp convention but was not generated by supabase migration new. Before local application, regenerate/rename it using the installed CLI workflow and pin the CLI version. This file has not been executed against any database.
