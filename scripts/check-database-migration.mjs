import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const migrationPath = resolve("supabase/migrations/20261211090000_database_foundation_v1.sql");
const sql = readFileSync(migrationPath, "utf8");
const ingestionPath = resolve("supabase/migrations/20261211120000_capture_ingestion_v1.sql");
const ingestionSql = readFileSync(ingestionPath, "utf8");
const sourceCollectionPath = resolve("netlify/functions/capture-sources.ts");
const sourceDetailPath = resolve("netlify/functions/capture-source.ts");
const sourceCollection = readFileSync(sourceCollectionPath, "utf8");
const sourceDetail = readFileSync(sourceDetailPath, "utf8");
const tables = [
  "conversations",
  "capture_sources",
  "messages",
  "capture_events",
  "integrity_checks",
  "message_search",
];

for (const table of tables) {
  assert.ok(new RegExp("create table public\\." + table + "\\s*\\(", "i").test(sql), "missing table: " + table);
  assert.ok(new RegExp("alter table public\\." + table + " enable row level security", "i").test(sql), "RLS not enabled: " + table);
  assert.ok(new RegExp("create policy " + table + "_select_own", "i").test(sql), "missing owner SELECT policy: " + table);
  assert.ok(new RegExp("grant select on public\\." + table + " to authenticated", "i").test(sql), "authenticated SELECT grant missing: " + table);
}

assert.equal((sql.match(/create table public\./gi) ?? []).length, 6, "expected exactly six public tables");
assert.ok(!/create policy[\s\S]*?\bon\s+public\.[\w]+\s+for\s+(insert|update|delete)\b/i.test(sql), "client write policy found");
assert.ok(/revoke all on public\.[\s\S]+?from public, anon, authenticated, service_role/i.test(sql), "default table privileges are not revoked from client and backend roles");
assert.ok(/grant select, insert on public\.messages to service_role/i.test(sql), "service role message ingestion grant missing");
assert.ok(!/grant\s+(?:[^;]*\bupdate\b|[^;]*\bdelete\b)[^;]*\bon\s+public\.messages\s+to\s+service_role/i.test(sql), "service role must not receive message UPDATE/DELETE");
assert.ok(/before update or delete on public\.messages/i.test(sql), "immutable message trigger missing");
assert.ok(/content_sha256 char\(64\)[\s\S]+?\[0-9a-f\]\{64\}/i.test(sql), "SHA-256 format constraint missing");
assert.ok(/using gin \(search_vector\)/i.test(sql), "GIN full-text index missing");
assert.ok(/evidence_type[\s\S]+?source_reference/i.test(sql), "complete-status evidence constraint missing");
assert.ok(/status = 'passed'[\s\S]+?expected_sha256 = observed_sha256/i.test(sql), "integrity status/hash consistency constraint missing");
assert.ok(!/\b(drop table|truncate|delete from)\b/i.test(sql), "destructive statement found");
assert.ok(/not been applied/i.test(sql), "migration provenance header missing");
assert.ok(/grant update \(display_name, adapter_version, is_enabled, cursor, last_received_at, metadata, updated_at\)[\s\S]+?on public\.capture_sources to service_role/i.test(sql), "source registry service-role column grants missing");

console.log("Database Foundation v1 static contract checks passed.");
console.log("Note: this does not parse or execute SQL; PostgreSQL validation remains required.");

assert.ok(/create or replace function public\.ingest_capture_batch\(/i.test(ingestionSql), "atomic ingestion RPC missing");
assert.ok(/security definer[\s\S]+?set search_path = ''/i.test(ingestionSql), "ingestion RPC security boundary missing");
assert.ok(/revoke all on function public\.ingest_capture_batch[\s\S]+?from public, anon, authenticated/i.test(ingestionSql), "ingestion RPC is not revoked from client roles");
assert.ok(/grant execute on function public\.ingest_capture_batch[\s\S]+?to service_role/i.test(ingestionSql), "ingestion RPC service-role grant missing");
assert.ok(/extensions\.digest\(convert_to\(v_content, 'UTF8'\), 'sha256'\)/i.test(ingestionSql), "database-side SHA-256 verification missing");
assert.ok(/on conflict \(owner_id, source_id, external_event_id\)[\s\S]+?do nothing/i.test(ingestionSql), "event idempotency conflict handling missing");
assert.ok(/on conflict \(owner_id, source_conversation_id\)[\s\S]+?where source_conversation_id is not null[\s\S]+?do update/i.test(ingestionSql), "conversation upsert must infer the partial unique index");
assert.ok(/for update/i.test(ingestionSql), "source/conversation row locking missing");
assert.ok(/insert into public\.message_search/i.test(ingestionSql), "derived search vector insertion missing");
assert.ok(/raise exception[\s\S]+?SOURCE_MESSAGE_PAYLOAD_CONFLICT/i.test(ingestionSql), "source-message conflict protection missing");
assert.ok(/not been applied/i.test(ingestionSql), "ingestion migration provenance header missing");

console.log("Capture Ingestion v1 static contract checks passed.");

assert.ok(sourceCollection.includes("authenticateRequest(request)"), "source collection authentication missing");
assert.ok(sourceCollection.includes("owner_id: auth.context.user.id"), "source creation owner is not session-derived");
assert.ok(sourceCollection.includes('owner_id: "eq." + auth.context.user.id'), "source list is not explicitly owner-filtered");
assert.ok(sourceCollection.includes('authorization: "Bearer " + auth.context.accessToken'), "source list does not use the user's JWT");
assert.ok(sourceCollection.includes("SUPABASE_SERVICE_ROLE_KEY"), "source creation trusted backend credential missing");
assert.ok(sourceCollection.includes("containsCredentialField"), "source metadata credential filter missing");
assert.ok(sourceDetail.includes("authenticateRequest(request)"), "source detail authentication missing");
assert.ok(sourceDetail.includes('owner_id: "eq." + auth.context.user.id'), "source detail is not explicitly owner-filtered");
assert.ok(sourceDetail.includes('authorization: "Bearer " + auth.context.accessToken'), "source detail read does not use the user's JWT");
assert.ok(sourceDetail.includes('onlyKeys(body, ["display_name", "adapter_version", "is_enabled", "metadata"])'), "source detail update allow-list missing");
assert.ok(sourceDetail.includes("containsCredentialField"), "source update metadata credential filter missing");
assert.ok(sourceDetail.includes('allow: "GET, PATCH"'), "source delete route must remain unavailable");

console.log("Source Registry static contract checks passed.");
