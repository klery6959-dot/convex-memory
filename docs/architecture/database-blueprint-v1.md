# Database Blueprint v1

**Status:** Proposed; no migrations have been run and no schema has been created.

## Planned tables

1. `conversations` — conversation identity and metadata.
2. `messages` — immutable original message records, ordering, provenance, and content hash.
3. `capture_sources` — registered authorized source adapters and configuration metadata.
4. `capture_events` — source event identity, event type, receipt details, and deduplication evidence.
5. `integrity_checks` — persisted verification results.
6. `message_search` — derived, rebuildable search index.

Additional operational tables may include `background_jobs` if required.

## Data integrity

- Compute SHA-256 hashes in trusted backend code.
- Do not normalize, trim, or transform original message text before storage or hashing.
- Raw message records are immutable in v1.
- Derived search data can be rebuilt from canonical records.
- Do not deduplicate solely by content hash; use stable source event identifiers and idempotency keys.

## Ordering and ingestion

- Distinguish source sequence, stored sequence, and received timestamp.
- Allocate stored sequence values transactionally.
- Ingestion batches must be atomic. Sequential client calls alone are not an atomic transaction boundary; use a database function or another transaction-capable backend boundary.
- Enforce event idempotency under concurrent delivery.

## Security

- Use a private schema where practical.
- Enable and test Row Level Security on exposed tables.
- Derive owner identity from authenticated context, not request payload.
- Keep service-role credentials backend-only.
- No destructive message mutation tools in v1.

## Capture completeness

Represent completeness as `complete`, `partial`, or `unknown`. A `complete` status requires verifiable source evidence such as a source manifest or equivalent authoritative boundary. Absence of known missing events is not sufficient evidence.

## Verification and operations

- Provide cursor-based pagination.
- Persist integrity-check results.
- Test backup and restore.
- Audit security-relevant actions without logging secrets or full raw message bodies.

Exact column names, constraints, indexes, and SQL migrations require review before implementation.
