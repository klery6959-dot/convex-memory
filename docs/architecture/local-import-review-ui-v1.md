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
