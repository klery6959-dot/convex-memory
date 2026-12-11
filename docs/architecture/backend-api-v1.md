# Backend API v1 — Initial implementation

## Scope implemented in the repository

The first authenticated read path is committed as Netlify Functions:

- `GET /api/health` — reports backend availability and whether required environment values are present. It does not claim that the database is connected.
- `GET /api/conversations` — lists the signed-in user's conversations using stable, snapshot-bounded keyset pagination.
- `GET /api/search?q=...` — searches the derived `message_search.search_vector` index and retrieves matching original messages.
- `GET /api/conversations/:id/messages` — returns a conversation's original messages in ascending sequence, with bounded pagination (100 messages per page).
- `GET /api/messages/:id` — retrieves one original message with its SHA-256 digest and source metadata.

These endpoints are implemented in source code but have not yet been runtime-verified against a local or hosted Supabase database.

## Authentication flow

1. The dashboard creates a browser Supabase client with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
2. A user requests an email sign-in link through Supabase Auth.
3. The browser session is persisted by the official Supabase JavaScript SDK.
4. Dashboard API requests send the session access token in `Authorization: Bearer <token>`.
5. The Netlify function validates the token through Supabase Auth's user endpoint.
6. The function calls the Data API using the publishable key and the same user's access token. PostgreSQL RLS remains the row-level authorization boundary.

The browser never receives the service-role key. The current read endpoints do not require it.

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
- `CURSOR_SIGNING_SECRET`

`SUPABASE_SERVICE_ROLE_KEY` is reserved for future trusted ingestion operations and is not used by these read endpoints. Never prefix it with `VITE_`.

## Supabase project configuration required before use

- Enable email OTP/magic-link authentication.
- Add the dashboard origin to the Auth redirect URL allow-list.
- Expose the `public` schema through the project's Data API settings so PostgREST can reach the tables.
- Apply the reviewed Database Foundation migration only after separate explicit authorization.

The migration has not been applied. Until the Data API is configured and the schema exists, conversation, transcript, message-detail, and search requests will return a clear API error rather than fabricated empty records.

## Not implemented yet

- Conversation-level counts and overview metrics.
- Capture ingestion and export import.
- Atomic batch writes and event idempotency.
- Integrity verification API.
- MCP server and MCP tools.
- Runtime verification against PostgreSQL/Supabase.
