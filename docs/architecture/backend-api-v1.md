# Backend API v1 — Initial implementation

## Scope implemented in the repository

The authenticated Netlify Functions currently include:

- `GET /api/health` — reports backend availability and whether required environment values are present. It does not claim that the database is connected.
- `GET /api/conversations` — lists the signed-in user's conversations using stable, snapshot-bounded keyset pagination.
- `GET /api/search?q=...` — searches the derived `message_search.search_vector` index and retrieves matching original messages.
- `GET /api/conversations/:id/messages` — returns a conversation's original messages in ascending sequence, with bounded pagination (100 messages per page).
- `GET /api/messages/:id` — retrieves one original message with its SHA-256 digest and source metadata.
- `POST /api/capture/ingest` — accepts one authorized source event containing 1–100 messages and submits it to the atomic database ingestion function.
- `GET /api/capture/sources` — lists the signed-in user's registered capture sources, optionally filtered by enabled status.
- `POST /api/capture/sources` — registers a source for the signed-in user.
- `GET /api/capture/sources/:id` — retrieves one source through the user's RLS context.
- `PATCH /api/capture/sources/:id` — updates the source display name, adapter version, enabled state, or metadata, scoped to the signed-in owner.

The ingestion endpoint and SQL function, and the Source Registry endpoints, are committed but have not been runtime-verified against PostgreSQL. No source adapter is connected.

## Authentication and authorization

1. The dashboard signs the user in through Supabase Auth.
2. API requests send the session access token in `Authorization: Bearer <token>`.
3. Each Netlify Function validates the token through Supabase Auth's user endpoint.
4. Read endpoints call the Data API with the publishable key and the same user's JWT; RLS remains the row-level authorization boundary.
5. The ingestion endpoint derives `owner_id` from the validated Auth user. It never accepts owner identity from the request body.
6. Only after validating the user's session does the server call the ingestion RPC using the server-only service-role key. That key is never sent to the browser.

The ingestion database function is executable only by `service_role`. It is a `SECURITY DEFINER` function with an empty search path and schema-qualified table/function references. Do not expose the service-role key to a client.

## Capture ingestion contract

### Request

`POST /api/capture/ingest`

Headers:

- `Authorization: Bearer <user access token>`
- `Content-Type: application/json`

Body:

```json
{
  "source_id": "00000000-0000-4000-8000-000000000001",
  "external_event_id": "provider-event-123",
  "source_occurred_at": "2026-12-11T08:30:00.000Z",
  "event_metadata": {},
  "source_cursor": {},
  "conversation": {
    "source_conversation_id": "provider-conversation-456",
    "title": "Example conversation",
    "started_at": "2026-12-11T08:00:00.000Z",
    "metadata": {}
  },
  "messages": [
    {
      "source_message_id": "provider-message-789",
      "source_created_at": "2026-12-11T08:30:00.000Z",
      "role": "user",
      "content": "Exact original text.  ",
      "metadata": {}
    }
  ]
}
```

The source ID must identify an enabled `capture_sources` row owned by the authenticated user. The source conversation ID and external event ID must be stable identifiers supplied by the source. A batch contains 1–100 messages and the raw JSON request is capped at 1 MB.

The API computes each message SHA-256 over UTF-8 bytes of the exact decoded content string. It does not trim, normalize whitespace, or rewrite message content. PostgreSQL independently recomputes and verifies each digest before insertion. The event payload hash is calculated from a canonicalized representation of the structured request, with array order preserved.

### Atomicity and idempotency

The API makes one call to `public.ingest_capture_batch`. PostgreSQL executes that function in one transaction:

1. Lock and validate the enabled source belonging to the authenticated owner.
2. Insert the capture event under the unique `(owner_id, source_id, external_event_id)` key.
3. If the event already exists with the same payload hash, return `duplicate` without creating rows. If its payload differs, return a conflict.
4. Upsert the source conversation and lock it to serialize message sequence allocation.
5. Verify each message digest, reject a reused source message ID with different content, and insert immutable message rows.
6. Insert the derived full-text search vector for each new message.
7. Update the conversation's last-message timestamp and the source receipt time/cursor.
8. Commit all changes together. Any exception rolls back the event, conversation, messages, search rows, and cursor update.

When the source supplies stable message IDs, they provide a second deduplication layer within a conversation. Content hashes are integrity checks, not standalone deduplication keys.

Successful new ingestion returns HTTP 201. An identical event retry returns HTTP 200. Reuse of an event/message identifier with different content returns HTTP 409. Unknown or disabled sources are rejected. Database validation errors are returned without partial writes.

### Current limitations

- The source record must already exist and be enabled in `capture_sources`; this endpoint does not create or authorize a source.
- The endpoint currently records `message_created` events only. Edit/delete/checkpoint/snapshot event adapters are not implemented.
- Completeness remains `unknown`; this endpoint does not claim a complete conversation.
- No automatic ChatGPT history access or source adapter is implied.
- The endpoint is code-complete only; runtime and PostgreSQL transaction behavior remain unverified until the local migration environment is available.


## Capture Source Registry

The registry exposes:

- `GET /api/capture/sources?limit=50&enabled=true|false`
- `POST /api/capture/sources`
- `GET /api/capture/sources/:id`
- `PATCH /api/capture/sources/:id`

Create accepts only `source_key`, `adapter_type`, optional `adapter_version`, `display_name`, and optional object `metadata`. The backend derives `owner_id` from the validated Supabase session. Clients cannot submit an owner ID, source ID, cursor, last-received timestamp, or enablement state. A new source starts enabled with an empty cursor.

List and detail reads use the user's access token and the owner-scoped `capture_sources` RLS policy. Create and update use the server-only service-role credential after user authentication; every write includes the authenticated owner ID as a server-derived filter/value. Updates are allow-listed to `display_name`, `adapter_version`, `is_enabled`, and `metadata`. Source identity (`source_key`, `adapter_type`) is immutable through this API. Disable a source by setting `is_enabled=false`; there is no delete endpoint.

A duplicate `source_key` for the same owner returns HTTP 409. Requests are limited to 64 KB and list responses to 100 rows. Do not place API tokens, passwords, private keys, or other credentials in source metadata; a dedicated secret-management integration is not implemented.

The repository migration grants the trusted service role column-scoped permission to update `display_name` and operational metadata. It does not grant authenticated clients write privileges. The migration remains repository-only and has not been applied.

## Pagination

The conversations endpoint defaults to 50 records and caps page size at 100. It orders by `updated_at DESC, id DESC` and uses a snapshot timestamp to keep later pages within the same result boundary.

The cursor is HMAC-SHA-256 signed, bound to the authenticated user, and expires after 24 hours. Set `CURSOR_SIGNING_SECRET` to a random server-only secret of at least 32 characters.

## Search

Search uses PostgREST's web-search full-text operator against `message_search.search_vector`. The index stores a derived `tsvector`, not a second copy of the original message text. Matching message content is fetched from `public.messages` under the same user JWT and RLS policies.

The initial endpoint returns up to 50 matches. Ranking, conversation filters, and paginated search are later increments.

## Transcript and message detail

The transcript endpoint first resolves the conversation under the signed-in user's RLS context, then returns message records ordered by their immutable sequence. It uses keyset pagination with an `after` sequence and a maximum page size of 100. The response includes original content and stored SHA-256 values; no content is modified. The message detail endpoint retrieves a single message by ID under the same user JWT and returns its original content, digest, source IDs/timestamps, capture timestamp, and metadata.

The dashboard's Messages module opens from a conversation row, displays the transcript in sequence, and fetches a selected message's detail separately. The interface is read-only; there are no update or delete controls.

## Required environment

### Dashboard build environment

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

### Netlify Functions environment

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (or legacy `SUPABASE_ANON_KEY`)
- `SUPABASE_SERVICE_ROLE_KEY` — server-only, required for capture ingestion
- `CURSOR_SIGNING_SECRET`

Never prefix a service-role key with `VITE_`.

## Supabase project configuration required before use

- Enable email OTP/magic-link authentication.
- Add the dashboard origin to the Auth redirect URL allow-list.
- Expose the `public` schema through the project's Data API settings so PostgREST can reach the tables and RPC.
- Apply the reviewed Database Foundation and Capture Ingestion migrations only after separate explicit authorization.

Neither migration has been applied. Until the Data API is configured and both migrations exist in the database, ingestion and read endpoints are not operational.

## Not implemented yet

- Runtime verification of the Capture Source Registry against the local PostgreSQL/Supabase stack.
- Authorized source adapter or export importer.
- Edit/delete/checkpoint/snapshot ingestion.
- Evidence-backed completeness updates.
- Integrity verification API.
- MCP server and MCP tools.
- Runtime verification against PostgreSQL/Supabase.


## HTTP handler verification

A Node.js built-in test suite is now committed at `tests/http/capture-api.test.mjs`. It exercises the Source Registry and Capture Ingestion handlers with mocked Supabase HTTP responses. It covers owner derivation and scoping, JWT versus service-role header boundaries, credential-metadata rejection, allow-listed source updates, exact message content preservation, SHA-256 generation, idempotent duplicate/conflict status mapping, and unauthenticated rejection.

Run it with `npm run test:http`. The suite is included in GitHub Actions. It is a handler-level contract suite only; it does not prove live PostgREST, RLS, PostgreSQL transaction atomicity, or deployed Netlify behavior. Execution is pending CI verification.


## CI verification result

GitHub Actions run 104 passed on 2026-12-11: TypeScript checks, static database/ingestion/registry contract checks, all 9 Capture HTTP handler tests (0 failures), and dashboard production build. The handler tests mock Supabase HTTP responses and therefore do not establish live database/RLS/transaction behavior.
