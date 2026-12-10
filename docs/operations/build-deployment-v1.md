# Build and Deployment Plan v1

**Status:** Planned; no application code or deployment pipeline exists.

## Planned stack

- React + Vite + TypeScript.
- Tailwind CSS.
- Netlify Functions (TypeScript).
- Supabase PostgreSQL and Auth.
- MCP Streamable HTTP after compatibility testing.
- Zod and JSON Schema.
- Vitest and Playwright.
- GitHub monorepo and GitHub Actions.

## Environments

- Development, staging, and production.
- Use versioned database migrations.
- Promotion path: Deploy Preview → staging → production.

## Quality gates

- Type checking and linting.
- Unit and integration tests.
- Ingestion idempotency and atomicity tests.
- Security and authorization tests.
- Data integrity tests.
- Backup/restore checks before production readiness.

## Deployment constraints

- Keep secrets in environment/secret stores, never in Git.
- Do not expose Supabase service-role credentials to the browser.
- Do not run hosted database migrations or production deployment without explicit authorization.
- Agent Runner usage and production deployment require separate explicit consent.
- Pin critical CLI/tool versions and review migration plans before applying them remotely.

Repository scaffold, local development setup, CI workflow, environment templates, and deployment configuration are not yet implemented.
