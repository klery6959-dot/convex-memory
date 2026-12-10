# UI/UX Baseline v1

**Status:** Product baseline; no UI has been built.

## Application structure

- Sidebar navigation and main content area.
- Dark theme by default, with a Light theme option.
- Desktop-first responsive layout, with mobile support.

## Planned modules

1. Overview
2. Conversations
3. Messages
4. Search
5. Capture Monitor
6. Integrity
7. Sources
8. Settings

## Core interaction requirements

- Transcript viewer is read-only.
- Conversation and message search are separate capabilities.
- Capture Monitor displays observed events and source status; it must not imply continuous capture when no source is connected.
- Integrity view displays verification outcomes and timestamps.
- Completeness state is explicit: `complete`, `partial`, or `unknown`.
- All data access goes through authenticated backend services.

## UX principles

- Show provenance and timestamps where useful.
- Make missing or uncertain data visible.
- Avoid presenting derived summaries as original source text.
- Clearly distinguish source-reported timestamps from locally recorded receipt timestamps.
- Provide pagination controls and visible continuation state for long transcripts.

Wireframes, accessibility review, component system, and detailed interaction states remain to be designed.
