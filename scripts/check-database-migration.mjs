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
  assert.match(sql, new RegExp("create table public\\\\." + table + "\\\\s*\\\\(", "i"), `missing table: ${table}`);
  assert.match(sql, new RegExp("alter table public\\\\." + table + " enable row level security", "i"), `RLS not enabled: ${table}`);
  assert.match(sql, new RegExp("create policy " + table + "_select_own", "i"), `missing owner SELECT policy: ${table}`);
  assert.match(sql, new RegExp("grant select on public\\\\." + table + " to authenticated", "i"), `authenticated SELECT grant missing: ${table}`);
}

assert.equal((sql.match(/create table public\\./gi) ?? []).length, 6, "expected exactly six public tables");
assert.doesNotMatch(sql, /create policy[\\s\\S]*?\\bon\\s+public\\.[\\w]+\\s+for\\s+(insert|update|delete)\\b/i, "client write policy found");
assert.match(sql, /revoke all on public\\.[\\s\\S]+?from anon/i, "anonymous table privileges are not revoked");
assert.match(sql, /grant select, insert on public\\.messages to service_role/i, "service role message ingestion grant missing");
assert.doesNotMatch(sql, /grant [^;]+ on public\\.messages to service_role;[^]*?grant (?:[^;]*update|[^;]*delete)[^;]* on public\\.messages to service_role/i, "service role must not receive message UPDATE/DELETE");
assert.match(sql, /before update or delete on public\\.messages/i, "immutable message trigger missing");
assert.match(sql, /content_sha256 char\\(64\\)[\\s\\S]+?\\[0-9a-f\\]\\{64\\}/i, "SHA-256 format constraint missing");
assert.match(sql, /using gin \\(search_vector\\)/i, "GIN full-text index missing");
assert.match(sql, /evidence_type[\\s\\S]+?source_reference/i, "complete-status evidence constraint missing");
assert.match(sql, /status = 'passed'[\\s\\S]+?expected_sha256 = observed_sha256/i, "integrity status/hash consistency constraint missing");
assert.doesNotMatch(sql, /\\b(drop table|truncate|delete from)\\b/i, "destructive statement found");
assert.match(sql, /not been applied/i, "migration provenance header missing");

console.log("Database Foundation v1 static contract checks passed.");
console.log("Note: this does not parse or execute SQL; PostgreSQL validation remains required.");
