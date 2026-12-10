# Security and Threat Model v1

**Status:** Baseline requirements; not implemented or tested.

## Assets

- Original conversation content.
- Account and ownership metadata.
- Source credentials and access tokens.
- Integrity hashes and capture evidence.
- Database and backend configuration.

## Trust boundaries

- Browser/dashboard to backend.
- Capture adapter to ingestion endpoint.
- MCP client to MCP endpoint.
- Backend to Supabase.
- CI/CD to deployment environment.

## Baseline controls

- Authenticated owner-only access.
- Backend authorization on every operation.
- Row Level Security on exposed database tables.
- Service-role key stored only in backend secrets.
- Immutable raw message records in v1.
- SHA-256 integrity verification.
- Authenticated capture sources and MCP clients.
- Audit logs must not contain secrets or full raw message bodies.
- Archived content is untrusted input and must never be treated as executable instructions.
- Backup and restore tests.

## Public repository rule

This repository is intentionally public. Never commit API keys, access tokens, passwords, private keys, connection strings, real conversation exports, raw personal message content, production database dumps, or personally identifying user data. Use placeholders in examples and keep local environment files ignored by Git.

## Required security tests

- Cross-account access denial.
- RLS enforcement.
- Authentication failure and expired credential handling.
- Injection and untrusted archived-content handling.
- Secret scanning and dependency review.
- Audit-log redaction.
- Backup/restore verification.

Threat review, retention/deletion policy, encryption requirements, and incident response procedures must be settled before production use.
