# MCP Authentication and Deployment v1

**Status:** Implemented in the feature branch; hosted OAuth configuration and end-to-end client verification are pending.

## Endpoints

- MCP Streamable HTTP: `POST /mcp`
- OAuth Protected Resource Metadata: `GET /.well-known/oauth-protected-resource/mcp`
- OAuth consent UI: `/oauth/consent?authorization_id=...`

The MCP endpoint uses the official Model Context Protocol TypeScript SDK and a stateless Web-standard Streamable HTTP transport. A fresh server and transport are created per request. Request bodies are limited to 128 KB.

## Authentication and authorization

1. The MCP client sends a Supabase OAuth access token as `Authorization: Bearer <token>`.
2. The backend validates the token against Supabase Auth's `/auth/v1/user` endpoint.
3. The authenticated user ID is taken only from the validated Auth response.
4. Database reads use the publishable key plus the user's access token, not the service-role key.
5. Owner-owned tables are additionally filtered by the authenticated user's `owner_id`; PostgreSQL RLS remains the authorization boundary.
6. Missing or invalid tokens are rejected before archive queries and receive a `WWW-Authenticate` challenge pointing to the protected-resource metadata document.

The metadata document advertises the Supabase OAuth authorization server. The consent UI shows the requesting client, redirect URI, and requested scopes before approving or denying access.

## Read-only tools

| Tool | Purpose | Bounds |
|---|---|---|
| `list_conversations` | List the caller's conversations | 1–50 rows; offset capped at 5,000 |
| `get_conversation` | Read a conversation and its original messages | 1–50 messages per page |
| `search_messages` | Search the caller's indexed messages | Query 2–200 characters; 1–25 matches |
| `list_sources` | List the caller's capture sources | 1–50 rows |

There are no ingestion, update, delete, integrity mutation, or administrative MCP tools.

## Hosted Supabase setup — manual prerequisite

The repository cannot enable hosted Supabase Auth settings. Before connecting an MCP client:

1. In Supabase Dashboard, open **Authentication → OAuth Server** and enable the OAuth 2.1 server.
2. Set the authorization path to `/oauth/consent`.
3. In **Authentication → URL Configuration**, set the Site URL to the deployed Convex Memory origin.
4. Review whether Dynamic Client Registration is required by the intended MCP client. Enable it only after accepting that compatible clients can register dynamically; review and revoke client grants regularly.
5. Verify the OAuth server's redirect URI policy and test the complete authorization-code + PKCE flow with a non-production client first.
6. If a browser-based MCP client sends an `Origin` header, set `MCP_ALLOWED_ORIGINS` to a comma-separated allow-list. Requests without an Origin header are accepted; unexpected browser origins are rejected.

Do not manually share bearer tokens or put service-role credentials in the browser, MCP settings, or GitHub.

## Security limitations before production

- The in-process rate limiter is a best-effort per-function-instance guard. It is not a distributed quota and must not be treated as a production-wide rate limit. Add and verify an edge/platform-wide rate limit before exposing this endpoint broadly.
- Hosted OAuth Server settings have not been enabled or verified by this code change.
- Cross-account isolation still depends on the existing Supabase RLS policies and must be exercised against a two-user test environment before production.
- The CI security tests currently cover protected-resource metadata, missing credentials, invalid bearer tokens, and rejected origins. They do not claim to prove the hosted OAuth flow or deployed runtime behavior.

## CI commands

- `npm run typecheck`
- `npm run test:mcp`
- `npm run test:http`
- `npm run test:integration` (requires the local Supabase integration workflow)
- `npm run build`

## Deployment policy

GitHub is the source of truth for code, pull requests, tests, and security review. Netlify is used only for Deploy Previews and approved production deployment. Production deployment requires explicit approval after review and successful CI.
