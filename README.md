# Convex Memory

A personal conversation-memory archive designed to preserve original conversation messages, their ordering, provenance, and verifiable integrity.

> **Project status:** Repository scaffold and Database Foundation v1 schema draft are committed. The migration has not been applied or validated against PostgreSQL. No production deployment exists.

## Goals

- Preserve captured message text exactly as received.
- Keep original messages immutable.
- Track capture provenance and evidence of source completeness.
- Support authenticated retrieval, search, and integrity verification.
- Be explicit about missing or partial capture; never imply complete history without evidence.

## Planned architecture

- Dashboard: React, Vite, TypeScript, Tailwind CSS.
- Backend: TypeScript Netlify Functions and shared service layer.
- Data: Supabase PostgreSQL and Supabase Auth.
- MCP: Streamable HTTP, subject to a compatibility test.
- Validation/testing: Zod, JSON Schema, Vitest, Playwright.
- CI/CD: GitHub Actions and Netlify.

## Documentation

- [Architecture overview](docs/architecture/overview.md)
- [Database blueprint](docs/architecture/database-blueprint-v1.md)
- [Database schema v1 and RLS design](docs/architecture/database-schema-v1.md)
- [Local database review workflow](docs/operations/local-database-review.md)
- [API and MCP specification](docs/architecture/api-mcp-spec-v1.md)
- [MCP authentication and deployment](docs/architecture/mcp-authentication-v1.md)
- [Initial backend API implementation](docs/architecture/backend-api-v1.md)
- [Capture integration](docs/architecture/capture-integration-v1.md)
- [Security and threat model](docs/security/threat-model-v1.md)
- [UI/UX baseline](docs/product/ui-ux-baseline-v1.md)
- [Build and deployment plan](docs/operations/build-deployment-v1.md)
- [Roadmap and status](docs/ROADMAP.md)

## Important constraints

1. Capture only from sources that explicitly authorize and provide the data.
2. MCP tool availability does not imply access to an application's full conversation history.
3. Raw message content is not normalized, trimmed, or silently rewritten.
4. Completeness is evidence-based: `complete`, `partial`, or `unknown`.
5. Never commit credentials, tokens, private conversation exports, or production data.

## Repository visibility

This repository is intentionally public. Keep it limited to source code, technical documentation, and non-sensitive examples. Never place personal conversation archives, secrets, or real user data here.

## Implementation status

The main branch includes an interactive React/Vite dashboard, Supabase email-link authentication, authenticated conversation listing, full-text search, read-only transcript and message detail endpoints, an authenticated capture source registry, and an authenticated capture ingestion endpoint backed by repository PostgreSQL migrations. The feature branch `feature/email-password-mcp-github-ci` replaces email-link sign-in with email/password and recovery, adds a Supabase OAuth consent route, and introduces a protected read-only MCP Streamable HTTP endpoint with four tools and boundary tests. The feature branch is not yet CI-verified or release-ready: hosted Supabase OAuth settings, two-user MCP isolation tests, distributed rate limiting, and browser acceptance remain pending. Netlify is used for deployment previews and approved production deployments only.
