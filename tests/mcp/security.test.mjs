import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import handler from "../../netlify/functions/mcp.ts";
import metadataHandler from "../../netlify/functions/mcp-metadata.ts";

const originalFetch = globalThis.fetch;
const originalUrl = process.env.SUPABASE_URL;
const originalKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const originalOrigins = process.env.MCP_ALLOWED_ORIGINS;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.SUPABASE_URL;
  else process.env.SUPABASE_URL = originalUrl;
  if (originalKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
  else process.env.SUPABASE_PUBLISHABLE_KEY = originalKey;
  if (originalOrigins === undefined) delete process.env.MCP_ALLOWED_ORIGINS;
  else process.env.MCP_ALLOWED_ORIGINS = originalOrigins;
});

test("publishes protected-resource metadata without exposing credentials", async () => {
  process.env.SUPABASE_URL = "https://example-project.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  const response = await metadataHandler(new Request(
    "https://archive.example/.well-known/oauth-protected-resource/mcp",
    { method: "GET" }
  ), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.resource, "https://archive.example/mcp");
  assert.deepEqual(body.authorization_servers, ["https://example-project.supabase.co/auth/v1"]);
  assert.equal(JSON.stringify(body).includes("service_role"), false);
});

test("rejects unauthenticated MCP requests with OAuth resource metadata challenge", async () => {
  process.env.SUPABASE_URL = "https://example-project.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Fetch must not be called without a bearer token");
  };
  const response = await handler(new Request("https://archive.example/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
  }), {});
  assert.equal(response.status, 401);
  assert.match(response.headers.get("www-authenticate") || "", /resource_metadata=/);
  assert.match(response.headers.get("www-authenticate") || "", /\.well-known\/oauth-protected-resource\/mcp/);
  assert.equal(fetchCalls, 0);
});

test("rejects invalid bearer tokens before any archive query", async () => {
  process.env.SUPABASE_URL = "https://example-project.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  const calls = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ message: "invalid token" }), { status: 401 });
  };
  const response = await handler(new Request("https://archive.example/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer invalid-token",
      "content-type": "application/json",
      accept: "application/json, text/event-stream"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
  }), {});
  assert.equal(response.status, 401);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /\/auth\/v1\/user$/);
});

test("rejects untrusted browser origins before authentication or data access", async () => {
  process.env.SUPABASE_URL = "https://example-project.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.MCP_ALLOWED_ORIGINS = "https://trusted.example";
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Fetch must not be called for a rejected origin");
  };
  const response = await handler(new Request("https://archive.example/mcp", {
    method: "POST",
    headers: {
      origin: "https://attacker.example",
      authorization: "Bearer anything",
      "content-type": "application/json",
      accept: "application/json, text/event-stream"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
  }), {});
  assert.equal(response.status, 403);
  assert.equal(fetchCalls, 0);
});

test("serves only read-only tools and scopes archive queries to the validated user", async () => {
  process.env.SUPABASE_URL = "https://example-project.supabase.co";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "must-not-be-used";
  const requests = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    requests.push({ url, headers: init?.headers });
    if (url.endsWith("/auth/v1/user")) {
      return Response.json({ id: "user-a", email: "a@example.test" });
    }
    if (url.includes("/rest/v1/conversations?")) {
      return Response.json([{ id: "conversation-a", title: "A private conversation" }]);
    }
    throw new Error("Unexpected outbound request");
  };

  const response = await handler(new Request("https://archive.example/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer valid-user-token",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25"
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "list_conversations", arguments: { limit: 2 } }
    })
  }), {});

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.result.isError, undefined);
  const toolOutput = JSON.parse(payload.result.content[0].text);
  assert.equal(toolOutput.data[0].id, "conversation-a");

  const archiveRequest = requests.find((entry) => entry.url.includes("/rest/v1/conversations?"));
  assert.ok(archiveRequest, "the authenticated tool should query the conversation table");
  const query = new URL(archiveRequest.url).searchParams;
  assert.equal(query.get("owner_id"), "eq.user-a");
  assert.match(archiveRequest.headers.authorization, /^Bearer valid-user-token$/);
  assert.equal(archiveRequest.headers.apikey, "public-test-key");
  assert.equal(archiveRequest.headers.authorization.includes("must-not-be-used"), false);
});
