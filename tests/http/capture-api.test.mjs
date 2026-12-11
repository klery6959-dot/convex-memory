import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import captureIngest from "../../netlify/functions/capture-ingest.ts";
import captureSources from "../../netlify/functions/capture-sources.ts";
import captureSource from "../../netlify/functions/capture-source.ts";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const USER_TOKEN = "test-user-access-token";
const SERVICE_KEY = "test-service-role-secret";
const PUBLISHABLE_KEY = "test-publishable-key";
const SUPABASE_URL = "https://supabase.test";
let calls = [];
let route;

function response(value, status = 200) {
  return Response.json(value, { status });
}

function installFetch() {
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    if (url.pathname === "/auth/v1/user") {
      assert.match(headers.get("authorization") ?? "", /^Bearer .+/);
      return route?.auth ? route.auth(url, init) : response({ id: OWNER_ID, email: "owner@example.test" });
    }
    if (route?.database) return route.database(url, init);
    throw new Error("Unexpected outbound request: " + method + " " + url);
  };
}

function request(path, { method = "GET", body, token = USER_TOKEN } = {}) {
  const headers = {};
  if (token) headers.authorization = "Bearer " + token;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request("https://functions.test" + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test.beforeEach(() => {
  calls = [];
  route = {};
  process.env.SUPABASE_URL = SUPABASE_URL;
  process.env.SUPABASE_PUBLISHABLE_KEY = PUBLISHABLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY;
  installFetch();
});

test("source list is owner-filtered and uses the user's JWT", async () => {
  route.database = async (url, init) => {
    assert.equal(url.pathname, "/rest/v1/capture_sources");
    assert.equal(url.searchParams.get("owner_id"), "eq." + OWNER_ID);
    assert.equal(url.searchParams.get("limit"), "100");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + USER_TOKEN);
    assert.equal(new Headers(init.headers).get("apikey"), PUBLISHABLE_KEY);
    return response([]);
  };

  const result = await captureSources(request("/api/capture/sources?limit=500"), {});
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).data, []);
  assert.equal(calls.length, 2);
});

test("source creation derives owner from the validated session", async () => {
  route.database = async (url, init) => {
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + SERVICE_KEY);
    const body = JSON.parse(init.body);
    assert.equal(body.owner_id, OWNER_ID);
    assert.equal(body.source_key, "chat-export");
    assert.equal(body.is_enabled, true);
    return response([{ id: SOURCE_ID, owner_id: OWNER_ID, source_key: body.source_key }]);
  };

  const result = await captureSources(request("/api/capture/sources", {
    method: "POST",
    body: { source_key: "chat-export", adapter_type: "export_import", display_name: "Chat export" }
  }), {});
  assert.equal(result.status, 201);
  assert.equal((await result.json()).data.owner_id, OWNER_ID);
});

test("source creation rejects credential-shaped metadata before database access", async () => {
  const result = await captureSources(request("/api/capture/sources", {
    method: "POST",
    body: {
      source_key: "unsafe",
      adapter_type: "webhook",
      display_name: "Unsafe",
      metadata: { nested: { api_key: "do-not-store" } }
    }
  }), {});
  assert.equal(result.status, 400);
  assert.equal(calls.length, 1, "only the Auth validation request should occur");
});

test("source detail read is owner-filtered and uses the user's JWT", async () => {
  route.database = async (url, init) => {
    assert.equal(url.pathname, "/rest/v1/capture_sources");
    assert.equal(url.searchParams.get("id"), "eq." + SOURCE_ID);
    assert.equal(url.searchParams.get("owner_id"), "eq." + OWNER_ID);
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + USER_TOKEN);
    return response([{ id: SOURCE_ID, owner_id: OWNER_ID }]);
  };

  const result = await captureSource(request("/api/capture/sources/" + SOURCE_ID), {});
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data.id, SOURCE_ID);
});

test("source PATCH is owner-scoped and uses an allow-listed update", async () => {
  route.database = async (url, init) => {
    assert.equal(init.method, "PATCH");
    assert.equal(url.searchParams.get("id"), "eq." + SOURCE_ID);
    assert.equal(url.searchParams.get("owner_id"), "eq." + OWNER_ID);
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + SERVICE_KEY);
    const body = JSON.parse(init.body);
    assert.equal(body.display_name, "Renamed");
    assert.equal("source_key" in body, false);
    assert.equal("owner_id" in body, false);
    return response([{ id: SOURCE_ID, display_name: "Renamed" }]);
  };

  const result = await captureSource(request("/api/capture/sources/" + SOURCE_ID, {
    method: "PATCH",
    body: { display_name: " Renamed " }
  }), {});
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data.display_name, "Renamed");
});

test("ingestion derives owner, preserves exact content, hashes UTF-8 and uses the server key", async () => {
  const exactContent = "Original text with trailing spaces  \n";
  route.database = async (url, init) => {
    assert.equal(url.pathname, "/rest/v1/rpc/ingest_capture_batch");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + SERVICE_KEY);
    const rpc = JSON.parse(init.body);
    assert.equal(rpc.p_owner_id, OWNER_ID);
    assert.equal(rpc.p_source_id, SOURCE_ID);
    assert.equal(rpc.p_messages[0].content, exactContent);
    assert.equal(
      rpc.p_messages[0].content_sha256,
      createHash("sha256").update(exactContent, "utf8").digest("hex")
    );
    assert.match(rpc.p_payload_sha256, /^[0-9a-f]{64}$/);
    return response({ status: "inserted", inserted_messages: 1, duplicate_messages: 0 });
  };

  const result = await captureIngest(request("/api/capture/ingest", {
    method: "POST",
    body: {
      source_id: SOURCE_ID,
      external_event_id: "event-001",
      conversation: { source_conversation_id: "conversation-001" },
      messages: [{ role: "user", content: exactContent }]
    }
  }), {});
  assert.equal(result.status, 201);
  assert.equal((await result.json()).data.status, "inserted");
});

test("an idempotent duplicate RPC result maps to HTTP 200", async () => {
  route.database = async () => response({ status: "duplicate", inserted_messages: 0, duplicate_messages: 0 });
  const result = await captureIngest(request("/api/capture/ingest", {
    method: "POST",
    body: {
      source_id: SOURCE_ID,
      external_event_id: "event-duplicate",
      conversation: { source_conversation_id: "conversation-001" },
      messages: [{ role: "assistant", content: "Already stored" }]
    }
  }), {});
  assert.equal(result.status, 200);
});

test("event idempotency conflicts map to HTTP 409", async () => {
  route.database = async () => response({ message: "IDEMPOTENCY_PAYLOAD_CONFLICT" }, 409);
  const result = await captureIngest(request("/api/capture/ingest", {
    method: "POST",
    body: {
      source_id: SOURCE_ID,
      external_event_id: "event-conflict",
      conversation: { source_conversation_id: "conversation-001" },
      messages: [{ role: "user", content: "Changed payload" }]
    }
  }), {});
  assert.equal(result.status, 409);
});

test("unauthenticated requests stop before any database operation", async () => {
  route.auth = async () => response({ message: "invalid token" }, 401);
  const result = await captureIngest(request("/api/capture/ingest", {
    method: "POST",
    token: "invalid-token",
    body: {
      source_id: SOURCE_ID,
      external_event_id: "event-unauthorized",
      conversation: { source_conversation_id: "conversation-001" },
      messages: [{ role: "user", content: "not stored" }]
    }
  }), {});
  assert.equal(result.status, 401);
  assert.equal(calls.length, 1);
});
