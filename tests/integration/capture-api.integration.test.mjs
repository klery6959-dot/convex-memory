import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import captureIngest from "../../netlify/functions/capture-ingest.ts";
import captureSources from "../../netlify/functions/capture-sources.ts";
import captureSource from "../../netlify/functions/capture-source.ts";

const SUPABASE_URL = process.env.SUPABASE_URL?.replace(/\/$/, "");
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
let ownerA, ownerB, sourceId;

function requireLocalEnv() {
  assert.ok(SUPABASE_URL, "SUPABASE_URL is required");
  assert.ok(PUBLISHABLE_KEY, "SUPABASE_PUBLISHABLE_KEY is required");
  assert.ok(SERVICE_ROLE_KEY, "SUPABASE_SERVICE_ROLE_KEY is required");
  assert.match(SUPABASE_URL, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/,
    "Only a loopback Supabase URL is allowed in integration tests");
}

async function createIdentity(label) {
  const email = "cm-" + label + "-" + randomUUID() + "@example.test";
  const password = "LocalTest-" + randomUUID() + "-Aa9!";
  const created = await fetch(SUPABASE_URL + "/auth/v1/admin/users", {
    method: "POST",
    headers: { apikey: SERVICE_ROLE_KEY, authorization: "Bearer " + SERVICE_ROLE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true })
  });
  assert.equal(created.status, 200, "local Auth admin user creation");
  const createdUser = await created.json();
  const userId = createdUser.id ?? createdUser.user?.id;
  assert.ok(userId);

  const signedIn = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: PUBLISHABLE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  assert.equal(signedIn.status, 200, "local Auth password sign-in");
  const session = await signedIn.json();
  assert.ok(session.access_token);
  assert.equal(session.user.id, userId);
  return { id: userId, token: session.access_token };
}

function request(path, identity, method="GET", body) {
  const headers = { authorization: "Bearer " + identity.token };
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request("http://127.0.0.1" + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function rest(path, identity=null) {
  const key = identity ? PUBLISHABLE_KEY : SERVICE_ROLE_KEY;
  const token = identity ? identity.token : SERVICE_ROLE_KEY;
  return fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers: { apikey: key, authorization: "Bearer " + token }
  });
}

async function readRows(response) {
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

test.before(async () => {
  requireLocalEnv();
  ownerA = await createIdentity("owner-a");
  ownerB = await createIdentity("owner-b");
  const result = await captureSources(request("/api/capture/sources", ownerA, "POST", {
    source_key: "integration-" + randomUUID(),
    adapter_type: "manual",
    display_name: "Local integration source"
  }), {});
  assert.equal(result.status, 201, await result.clone().text());
  sourceId = (await result.json()).data.id;
  assert.ok(sourceId);
});

test("real Auth and PostgREST enforce Source Registry owner isolation", async () => {
  const a = await captureSources(request("/api/capture/sources", ownerA), {});
  assert.equal(a.status, 200);
  assert.ok((await a.json()).data.some(x => x.id === sourceId));

  const b = await captureSources(request("/api/capture/sources", ownerB), {});
  assert.equal(b.status, 200);
  assert.equal((await b.json()).data.some(x => x.id === sourceId), false);

  const detail = await captureSource(request("/api/capture/sources/" + sourceId, ownerB), {});
  assert.equal(detail.status, 404);
});

test("real RPC persists exact content and SHA-256, and retries idempotently", async () => {
  const eventId = "integration-event-" + randomUUID();
  const messageId = "integration-message-" + randomUUID();
  const content = "Original multilingual text: café 雪  \nsecond line\t";
  const payload = {
    source_id: sourceId,
    external_event_id: eventId,
    source_cursor: { integration_cursor: "cursor-1" },
    conversation: { source_conversation_id: "integration-conversation-" + randomUUID(), title: "Integration transcript" },
    messages: [{ source_message_id: messageId, role: "user", content }]
  };

  const inserted = await captureIngest(request("/api/capture/ingest", ownerA, "POST", payload), {});
  assert.equal(inserted.status, 201, await inserted.clone().text());
  assert.equal((await inserted.json()).data.status, "inserted");

  const duplicate = await captureIngest(request("/api/capture/ingest", ownerA, "POST", payload), {});
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).data.status, "duplicate");

  const query = new URLSearchParams({
    select: "id,owner_id,content,content_sha256,source_message_id",
    owner_id: "eq." + ownerA.id,
    source_message_id: "eq." + messageId
  });
  const rows = await readRows(await rest("messages?" + query.toString()));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].content, content);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  const expected = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  assert.equal(rows[0].content_sha256, expected);

  const ownerBRows = await readRows(await rest("messages?" + query.toString(), ownerB));
  assert.deepEqual(ownerBRows, []);
});

test("real database rejects changed payload reuse for the same event ID", async () => {
  const eventId = "integration-conflict-" + randomUUID();
  const payload = {
    source_id: sourceId,
    external_event_id: eventId,
    conversation: { source_conversation_id: "integration-conflict-conv-" + randomUUID() },
    messages: [{ role: "user", content: "original payload" }]
  };
  const first = await captureIngest(request("/api/capture/ingest", ownerA, "POST", payload), {});
  assert.equal(first.status, 201);
  const changed = structuredClone(payload);
  changed.messages[0].content = "different payload";
  const second = await captureIngest(request("/api/capture/ingest", ownerA, "POST", changed), {});
  assert.equal(second.status, 409);
});

test("PostgreSQL rolls back the entire batch after a later message conflict", async () => {
  const eventId = "integration-atomic-" + randomUUID();
  const conversationId = "integration-atomic-conv-" + randomUUID();
  const messageId = "integration-atomic-message-" + randomUUID();
  const result = await captureIngest(request("/api/capture/ingest", ownerA, "POST", {
    source_id: sourceId,
    external_event_id: eventId,
    conversation: { source_conversation_id: conversationId },
    messages: [
      { source_message_id: messageId, role: "user", content: "first row should roll back" },
      { source_message_id: messageId, role: "assistant", content: "conflicting second row" }
    ]
  }), {});
  assert.equal(result.status, 409);

  const eventRows = await readRows(await rest("capture_events?" + new URLSearchParams({
    select: "id", owner_id: "eq." + ownerA.id, external_event_id: "eq." + eventId
  })));
  const conversationRows = await readRows(await rest("conversations?" + new URLSearchParams({
    select: "id", owner_id: "eq." + ownerA.id, source_conversation_id: "eq." + conversationId
  })));
  const messageRows = await readRows(await rest("messages?" + new URLSearchParams({
    select: "id", owner_id: "eq." + ownerA.id, source_message_id: "eq." + messageId
  })));
  assert.deepEqual(eventRows, []);
  assert.deepEqual(conversationRows, []);
  assert.deepEqual(messageRows, []);
});

test("disabled source is rejected by the actual database RPC", async () => {
  const disabled = await captureSource(request("/api/capture/sources/" + sourceId, ownerA, "PATCH", {
    is_enabled: false
  }), {});
  assert.equal(disabled.status, 200);
  const result = await captureIngest(request("/api/capture/ingest", ownerA, "POST", {
    source_id: sourceId,
    external_event_id: "integration-disabled-" + randomUUID(),
    conversation: { source_conversation_id: "integration-disabled-conv-" + randomUUID() },
    messages: [{ role: "user", content: "must not be stored" }]
  }), {});
  assert.equal(result.status, 409);
});
