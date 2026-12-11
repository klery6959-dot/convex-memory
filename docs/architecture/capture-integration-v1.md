# Capture Integration Specification v1

**Status:** Authenticated Source Registry and ingestion endpoint/database function are committed; runtime verification is pending. No source adapters are connected.

## Authorized source types

- Native API or webhook explicitly provided by the source platform.
- Authorized connector with documented access.
- User-provided export importer.
- Manual ingestion.

A source must actually provide the event or data. Do not assume that an application exposes its complete conversation history.

## Adapter responsibilities

1. Authenticate and validate the source.
2. Preserve the exact received message text.
3. Attach source identity, conversation identity, event identity, event type, and source ordering metadata when available.
4. Record receipt time separately from source event time.
5. Supply evidence supporting completeness claims.
6. Handle retries idempotently.
7. Provide stable external event IDs and, when available, stable source message IDs.

## Source Registry

The authenticated registry provides source listing, registration, detail retrieval, and updates. It derives ownership from the validated Supabase user identity, uses owner-scoped RLS for reads, and filters all privileged writes by that same server-derived owner ID. Source identity fields are immutable through the API; a source is disabled rather than deleted. Registry metadata must not contain credentials.

## Implemented ingestion path

`POST /api/capture/ingest` validates the signed-in user's Supabase session, derives the owner ID from that validated identity, and accepts one event with 1–100 messages. The source must already be registered and enabled for that owner.

The backend:

- Computes SHA-256 for each exact message content string using UTF-8 encoding.
- Computes a canonical event-payload hash for retry comparison.
- Sends the complete batch to one PostgreSQL RPC call using a server-only service-role credential.
- Never accepts an owner ID from the caller.
- Never places the service-role credential in browser code.

The database function verifies message hashes again, checks source ownership and enabled status, inserts the event, conversation, original messages, and derived search vectors, and updates source cursor/receipt metadata in one transaction. It locks the source and conversation rows to serialize event retries and per-conversation sequence allocation.

## Event handling

- Deduplicate event delivery by stable `(owner_id, source_id, external_event_id)`.
- If the same event ID arrives with the same payload hash, return a duplicate result without writes.
- If the same event ID is reused with a different payload hash, reject with a conflict.
- If a source message ID already exists in the same conversation with the same content hash, skip the duplicate message.
- If a source message ID is reused with different content, reject the entire batch.
- Never deduplicate solely by content hash.
- Distinguish source sequence, stored sequence, and received timestamp.
- Preserve edit/delete notifications as separate metadata events; do not rewrite original raw messages in v1.
- Record adapter type/version, cursor/checkpoint, event type, and payload hash where appropriate.

## Transaction boundary

All database writes for one ingestion request are performed by one Postgres function call. PostgreSQL executes that function within a transaction. An exception at any point rolls back the event row, conversation changes, inserted messages, search vectors, and cursor updates together. Sequential REST inserts are not an acceptable substitute for this atomic boundary.

## Completeness states

- `complete`: authoritative source evidence establishes the captured boundary.
- `partial`: evidence shows that only part of the source range was captured.
- `unknown`: available evidence cannot establish completeness.

Do not infer `complete` merely because no gaps have yet been observed. The current ingestion endpoint leaves completeness as `unknown`; evidence ingestion is a later increment.

## Current limits and prerequisites

- One batch: 1–100 messages.
- Request body: maximum 1 MB.
- Source must already exist in `capture_sources` and be enabled.
- Only `message_created` events are accepted in this first increment.
- No source adapter or automatic history capture is connected.
- The Database Foundation and Capture Ingestion migrations are repository-only and have not been applied to Supabase.
- Runtime transaction, retry, and rollback behavior has not yet been tested against PostgreSQL.

## Testing requirements

- Duplicate delivery and retry tests.
- Same event ID with changed payload conflict.
- Same source message ID with changed content conflict.
- Out-of-order event tests.
- Missing/partial source data tests.
- Exact text preservation tests, including whitespace and Unicode.
- Hash mismatch rejection.
- Atomic batch failure tests.
- Concurrent sequence allocation tests.
- Source authentication and authorization tests.
