# Local Import Review UI v1

**Status:** Implemented in the dashboard and validated by the standard CI type-check/build. Manual browser acceptance testing remains pending. This feature does not connect to ChatGPT or transmit selected export data.

## User flow

1. Open the dashboard's **Local Import** module.
2. Select one or more extracted `.json` files from a ChatGPT Data Export.
3. The browser reads each selected file with the File API and passes UTF-8 text to `ChatGPTExportAdapter`.
4. The review screen displays selected file names and sizes, conversation/message counts, skipped-message count, up to 12 conversation records, and up to 30 parser diagnostics.
5. The user acknowledges the limitations and confirms the review.
6. Confirmation only changes local UI state. It does not register a source, generate ingestion requests, call an API, or write to Supabase.

## Local processing and limits

- No ChatGPT login, OAuth, cookies, tokens, browser scraping, or remote fetch.
- No API calls from this component.
- No selected file bytes or parsed preview are persisted to localStorage, IndexedDB, or a backend.
- Selected JSON files must be extracted before selection.
- Maximum per-file size: 50 MiB.
- Maximum total selected size per review: 200 MiB.
- The component retains the parsed preview in tab memory until the user clears it or closes the tab.
- The Clear local preview action removes preview state and resets the file input.
- ZIP parsing and actual ingestion are intentionally out of scope for this review-only increment.

## Review semantics

The preview is not an assurance of archive completeness. It explicitly labels completeness as `unknown`. Unsupported multimodal content is counted and shown in diagnostics. Alternative message branches are retained by the parser and deterministically ordered for archive display.

## Next increment

A separate, explicit ingestion-confirmation workflow can be added after the user reviews the preview. That future step must:
- require a registered and enabled source ID;
- display the exact conversation/message totals and diagnostics again;
- require a separate final confirmation;
- send batches sequentially to the authenticated capture API;
- show per-batch outcomes and safe retry behavior;
- never auto-register sources or send on file selection/review confirmation.

## Explicit ingestion confirmation and sequential sender v1

**Status:** Implemented in the dashboard; CI and synthetic test verification pending.

After the local review is explicitly confirmed, a separate ingestion panel becomes available. The panel:
- Loads the authenticated account's existing source registry only after the user presses **Load registered sources**.
- Filters to enabled UUID sources with adapter type `export_import`; it never creates or registers a source.
- Builds deterministic ingestion requests with the adapter's existing stable external event IDs and a maximum of 100 messages per batch.
- Shows batch and message totals, parser diagnostic count, skipped-message count, selected source identity, and unknown completeness before transmission.
- Requires a distinct final checkbox and **AUTHORIZE & SEND BATCHES** action.
- Sends requests sequentially to `POST /api/capture/ingest`; it does not start the next batch after an HTTP failure or an unknown network outcome.
- Shows each batch as pending, sending, succeeded, failed, or unknown, including safe response counts where available.
- Retries a failed or unknown batch using the same in-memory request object, source ID, external event ID, and payload. The backend's event idempotency contract makes an ambiguous retry safe; a duplicate response is treated as success.
- Does not persist batch payloads or raw message content in browser storage or logs.

The sender is scoped to the currently authenticated archive session. It does not authenticate to ChatGPT or connect a personal ChatGPT account. Actual transmission only occurs after the separate final confirmation. This implementation has not been exercised against a hosted database or deployed service.

Manual browser acceptance with synthetic data remains required. CI should verify type-check/build and the existing synthetic adapter/HTTP suites before marking this increment verified.
## Sequential batch sender automated tests

The orchestration is extracted into `packages/core/src/capture/sequential-batch-sender.ts`, which keeps ordering and retry decisions independently testable without React, browser APIs, network access, or a database. The suite passed in GitHub Actions CI run `48704167754`, including TypeScript checks, adapter and HTTP suites, and the dashboard production build. `tests/capture/sequential-batch-sender.test.mjs` uses synthetic request objects and an injected fake transport.

Automated cases:
- Confirms strict request order and maximum concurrent sends of one.
- Confirms an HTTP failure stops the sequence and leaves later batches pending.
- Confirms retry receives the identical request object and stable external event ID.
- Confirms a duplicate/idempotent API response is classified as success and reports duplicate counts.
- Confirms a thrown network error becomes `unknown`, stops later sends, and can be retried with the same event ID before continuing.

Run locally with `npm run test:sender`. The CI validation workflow runs this suite independently of the ephemeral local Supabase integration workflow. The tests do not call any API endpoint or require Supabase credentials.