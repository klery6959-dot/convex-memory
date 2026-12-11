import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const migrationPath = resolve("supabase/migrations/20261211090000_database_foundation_v1.sql");
const sql = readFileSync(migrationPath, "utf8");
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
assert.ok(/revoke all on public\.[\s\S]+?from anon/i.test(sql), "anonymous table privileges are not revoked");
assert.ok(/grant select, insert on public\.messages to service_role/i.test(sql), "service role message ingestion grant missing");
assert.ok(!/grant\s+(?:[^;]*\bupdate\b|[^;]*\bdelete\b)[^;]*\bon\s+public\.messages\s+to\s+service_role/i.test(sql), "service role must not receive message UPDATE/DELETE");
assert.ok(/before update or delete on public\.messages/i.test(sql), "immutable message trigger missing");
assert.ok(/content_sha256 char\(64\)[\s\S]+?\[0-9a-f\]\{64\}/i.test(sql), "SHA-256 format constraint missing");
assert.ok(/using gin \(search_vector\)/i.test(sql), "GIN full-text index missing");
assert.ok(/evidence_type[\s\S]+?source_reference/i.test(sql), "complete-status evidence constraint missing");
assert.ok(/status = 'passed'[\s\S]+?expected_sha256 = observed_sha256/i.test(sql), "integrity status/hash consistency constraint missing");
assert.ok(!/\b(drop table|truncate|delete from)\b/i.test(sql), "destructive statement found");
assert.ok(/not been applied/i.test(sql), "migration provenance header missing");

console.log("Database Foundation v1 static contract checks passed.");
console.log("Note: this does not parse or execute SQL; PostgreSQL validation remains required.");
