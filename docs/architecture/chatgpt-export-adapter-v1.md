# ChatGPT Export Adapter v1

**Status:** Implemented as a local, file-driven adapter. Synthetic fixture tests are included. No ChatGPT account, personal export, hosted database, or deployment is connected.

## Adapter selection

The first adapter is a user-provided ChatGPT Data Export importer. This is preferred over scraping, browser-session extraction, or undocumented endpoints because the account owner explicitly requests and selects the export. OpenAI documents that an export ZIP contains conversation JSON files and an export viewer; larger exports may split conversations across numbered JSON files.

The export is a point-in-time snapshot. It is not a live event stream and does not prove that all conversations ever held by the account are present. Imported completeness therefore remains `unknown`.

## Interface

`ChatGPTExportAdapter` implements `AuthorizedCaptureAdapter<ChatGPTExportFile[], ChatGPTExportPreview>`.

Input is one or more explicitly selected, extracted UTF-8 JSON files. The adapter accepts a conversation array or one conversation object per file. ZIP extraction and network access are deliberately outside this first increment.

Output includes:
- adapter type/version;
- selected file names;
- normalized conversations and messages;
- counts of imported and skipped messages;
- structured diagnostics;
- completeness fixed to `unknown`.

## Normalization rules

- Conversation identity comes from the export conversation `id`.
- Message identity comes from `message.id`; node ID is a diagnosed fallback.
- Every mapped message node with supported text content is retained, including alternative branch nodes.
- Nodes are deterministically ordered by source `create_time`, then node ID. This creates a stable linear archive view; it does not claim that all branch messages formed one canonical dialogue.
- Text `content.parts` arrays are joined without inserting separators. The original string-part array is retained in message metadata to preserve boundaries.
- Messages with non-string/multimodal parts are skipped with an explicit diagnostic. The adapter never silently flattens attachments or fabricates textual descriptions.
- Source timestamps are converted from epoch seconds to ISO-8601 when valid.
- Conversation snapshot SHA-256 is computed from canonicalized source JSON.

## Ingestion flow

1. User selects extracted `conversations.json` and/or numbered conversation JSON files.
2. Adapter parses and produces a preview. No network call occurs.
3. User reviews counts and diagnostics, then separately registers/enables a `chatgpt_export` source through the authenticated Source Registry.
4. Caller invokes `buildChatGPTIngestionRequests(sourceId, preview)` after explicit confirmation.
5. The pure builder creates deterministic per-conversation snapshot event IDs and splits messages into batches of at most 100.
6. A separate authenticated client sends each request to `POST /api/capture/ingest`. The server derives owner identity and the database transaction handles idempotency and atomicity.
7. Identical snapshot retries use the same event IDs. A changed snapshot produces new event IDs; stable message IDs continue to enforce message-level idempotency/conflict checks.

The adapter and request builder do not register sources, send HTTP requests, persist files, or access credentials.

## Known limits and next steps

- The adapter expects extracted JSON files; ZIP parsing is a separate increment.
- The export format is not treated as a formal, versioned public schema. Unknown structures fail closed or produce diagnostics.
- Unsupported multimodal content is skipped and counted; it is not represented as original text.
- Alternative branches are retained but deterministically linearized, so a future graph-aware archive view may be preferable.
- Very large conversations may create multiple event batches. The caller should send them sequentially so cursor progression remains understandable.
- Export completeness is unknown. Missing/deleted content cannot be reconstructed from the export.
- Synthetic tests establish parser and request-builder behavior only; no personal export or live service integration has been tested.
