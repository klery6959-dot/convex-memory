# API and MCP Specification v1

**Status:** Proposed interface baseline; not implemented.

## Planned tools

1. `save_message`
2. `save_conversation_batch`
3. `get_capture_status`
4. `get_conversation`
5. `get_message`
6. `list_conversations`
7. `search_conversations`
8. `search_messages`
9. `verify_integrity`
10. `get_conversation_status`

## Contract principles

- MCP transport: Streamable HTTP, subject to a compatibility test.
- Define input and output contracts with JSON Schema.
- Authenticate every request.
- Derive `owner_id` from authenticated identity; never accept it as authoritative AI input.
- Use request IDs and audit logs.
- Validate inputs at the boundary.
- Return structured, stable error codes.

## Pagination and retrieval

- Default page size: 50; maximum: 100.
- Use cursor pagination.
- `get_conversation` must expose continuation state and allow the caller to retrieve every page until `has_more=false`; never silently truncate.
- `search_messages` returns snippets and references.
- `get_message` returns the full original message.

## Ingestion

- Batch maximum: 100 messages per request.
- Deduplicate by stable source event identity/idempotency key.
- Preserve source ordering metadata.
- Persist batch atomically.
- Reject or quarantine invalid events without silently altering raw text.

## Integrity

`verify_integrity` recomputes stored content hashes and persists the outcome. The response should distinguish verified, mismatch, and operational failure.

No delete or edit-message tools are included in v1. Source edits/deletions, if received, are represented as separate metadata events and do not mutate the immutable original record.

Detailed JSON Schemas, auth mechanism, error catalogue, rate limits, and transport compatibility tests must be finalized before implementation.
