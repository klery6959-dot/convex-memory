import test from "node:test";
import assert from "node:assert/strict";
import { ChatGPTExportAdapter, buildChatGPTIngestionRequests } from "../../packages/core/src/adapters/chatgpt-export.ts";

const fixture = {
  id: "conv-synthetic-001",
  title: "Synthetic test conversation",
  create_time: 1765000000,
  update_time: 1765000300,
  current_node: "node-assistant",
  mapping: {
    "node-user": {
      id: "node-user",
      parent: null,
      children: ["node-assistant"],
      message: {
        id: "msg-user-001",
        author: { role: "user" },
        create_time: 1765000001,
        content: { content_type: "text", parts: ["Hello ", "world  "] }
      }
    },
    "node-assistant": {
      id: "node-assistant",
      parent: "node-user",
      children: [],
      message: {
        id: "msg-assistant-001",
        author: { role: "assistant" },
        create_time: 1765000002,
        content: { content_type: "text", parts: ["Synthetic reply."] }
      }
    },
    "node-system": { id: "node-system", parent: null, children: [], message: null }
  }
};

test("parses synthetic ChatGPT export and retains exact string parts in metadata", async () => {
  const adapter = new ChatGPTExportAdapter();
  const preview = await adapter.parse([{ name: "conversations.json", text: JSON.stringify([fixture]) }]);

  assert.equal(preview.conversation_count, 1);
  assert.equal(preview.imported_message_count, 2);
  assert.equal(preview.skipped_message_count, 0);
  assert.equal(preview.completeness, "unknown");
  assert.deepEqual(preview.conversations[0].messages.map((message) => message.role), ["user", "assistant"]);
  assert.equal(preview.conversations[0].messages[0].content, "Hello world  ");
  assert.deepEqual(preview.conversations[0].messages[0].metadata.export_content_parts, ["Hello ", "world  "]);
});

test("reports unsupported multimodal content rather than silently flattening it", async () => {
  const mixed = structuredClone(fixture);
  mixed.mapping["node-assistant"].message.content.parts = ["Text", { image: "omitted" }];
  const preview = await new ChatGPTExportAdapter().parse([{ name: "part-0001.json", text: JSON.stringify(mixed) }]);
  assert.equal(preview.imported_message_count, 1);
  assert.equal(preview.skipped_message_count, 1);
  assert.equal(preview.diagnostics[0].code, "UNSUPPORTED_MESSAGE_CONTENT");
});

test("rejects malformed JSON and duplicate conversation IDs", async () => {
  const adapter = new ChatGPTExportAdapter();
  await assert.rejects(() => adapter.parse([{ name: "broken.json", text: "{" }]), /Invalid JSON/);
  await assert.rejects(() => adapter.parse([
    { name: "one.json", text: JSON.stringify([fixture]) },
    { name: "two.json", text: JSON.stringify([fixture]) }
  ]), /Duplicate conversation ID/);
});

test("builds deterministic, idempotent bounded ingestion requests without sending them", async () => {
  const preview = await new ChatGPTExportAdapter().parse([{ name: "conversations.json", text: JSON.stringify([fixture]) }]);
  const first = await buildChatGPTIngestionRequests("22222222-2222-4222-8222-222222222222", preview);
  const second = await buildChatGPTIngestionRequests("22222222-2222-4222-8222-222222222222", preview);
  assert.deepEqual(first, second);
  assert.equal(first.length, 1);
  assert.match(first[0].external_event_id, /^chatgpt-export:v1:/);
  assert.equal(first[0].messages.length, 2);
  assert.equal(first[0].event_metadata.completeness, "unknown");
  assert.equal(first[0].messages[0].content, "Hello world  ");
  await assert.rejects(() => buildChatGPTIngestionRequests("not-a-uuid", preview), /UUID/);
});

test("splits large conversations into ingestion batches of at most 100", async () => {
  const large = structuredClone(fixture);
  large.mapping = {};
  for (let index = 0; index < 205; index += 1) {
    const nodeId = `node-${index}`;
    large.mapping[nodeId] = {
      id: nodeId,
      parent: null,
      children: [],
      message: {
        id: `message-${index}`,
        author: { role: "user" },
        create_time: 1765000000 + index,
        content: { content_type: "text", parts: [`message ${index}`] }
      }
    };
  }
  const preview = await new ChatGPTExportAdapter().parse([{ name: "conversations.json", text: JSON.stringify([large]) }]);
  const requests = await buildChatGPTIngestionRequests("22222222-2222-4222-8222-222222222222", preview);
  assert.deepEqual(requests.map((request) => request.messages.length), [100, 100, 5]);
  assert.equal(new Set(requests.map((request) => request.external_event_id)).size, 3);
});
