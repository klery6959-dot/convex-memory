# Capture Integration Specification v1

**Status:** Proposed; no adapters are connected.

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

## Event handling

- Deduplicate using stable external event IDs or idempotency keys.
- Never deduplicate solely by content hash.
- Distinguish source sequence, stored sequence, and received timestamp.
- Preserve edit/delete notifications as separate metadata events; do not rewrite original raw messages in v1.
- Record adapter type/version, cursor/checkpoint, event type, and payload hash where appropriate.

## Completeness states

- `complete`: authoritative source evidence establishes the captured boundary.
- `partial`: evidence shows that only part of the source range was captured.
- `unknown`: available evidence cannot establish completeness.

Do not infer `complete` merely because no gaps have yet been observed.

## Testing requirements

- Duplicate delivery and retry tests.
- Out-of-order event tests.
- Missing/partial source data tests.
- Exact text preservation tests, including whitespace and Unicode.
- Atomic batch failure tests.
- Source authentication and authorization tests.
