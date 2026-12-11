import test from "node:test";
import assert from "node:assert/strict";
import { sendCaptureBatchesSequentially } from "../../packages/core/src/capture/sequential-batch-sender.ts";

function request(eventId) {
  return {
    external_event_id: eventId,
    messages: [{ external_message_id: "synthetic-message-" + eventId, role: "user", content: "synthetic payload" }]
  };
}

function states(count) {
  return Array.from({ length: count }, () => ({ status: "pending", detail: "pending" }));
}

test("sends batches in strict sequence and never overlaps requests", async () => {
  const requests = [request("event-1"), request("event-2"), request("event-3")];
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const result = await sendCaptureBatchesSequentially(
    requests,
    states(3),
    async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      calls.push(item.external_event_id);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return { ok: true, status: 200, body: { data: { status: "inserted" } } };
    },
    () => {}
  );

  assert.deepEqual(calls, ["event-1", "event-2", "event-3"]);
  assert.equal(maxActive, 1);
  assert.deepEqual(result.map((item) => item.status), ["succeeded", "succeeded", "succeeded"]);
});

test("stops immediately after an HTTP failure and leaves later batches pending", async () => {
  const requests = [request("event-1"), request("event-2"), request("event-3")];
  const calls = [];
  const result = await sendCaptureBatchesSequentially(
    requests,
    states(3),
    async (item) => {
      calls.push(item.external_event_id);
      if (item.external_event_id === "event-2") {
        return { ok: false, status: 409, body: { error: "synthetic conflict" } };
      }
      return { ok: true, status: 200, body: { data: { status: "inserted" } } };
    },
    () => {}
  );

  assert.deepEqual(calls, ["event-1", "event-2"]);
  assert.deepEqual(result.map((item) => item.status), ["succeeded", "failed", "pending"]);
  assert.equal(result[1].httpStatus, 409);
  assert.match(result[1].detail, /synthetic conflict/);
});

test("retry reuses the exact same request object and external event ID", async () => {
  const originalRequest = request("stable-event-id-001");
  let firstAttempt = true;
  const firstCalls = [];
  const first = await sendCaptureBatchesSequentially(
    [originalRequest],
    states(1),
    async (item) => {
      firstCalls.push(item);
      if (firstAttempt) {
        firstAttempt = false;
        return { ok: false, status: 503, body: { error: "synthetic temporary failure" } };
      }
      return { ok: true, status: 200, body: { data: { status: "inserted" } } };
    },
    () => {}
  );
  assert.equal(first[0].status, "failed");

  const retryCalls = [];
  const retried = await sendCaptureBatchesSequentially(
    [originalRequest],
    first,
    async (item) => {
      retryCalls.push(item);
      return { ok: true, status: 200, body: { data: { status: "inserted" } } };
    },
    () => {},
    0
  );

  assert.equal(firstCalls[0], originalRequest);
  assert.equal(retryCalls[0], originalRequest);
  assert.equal(retryCalls[0].external_event_id, "stable-event-id-001");
  assert.deepEqual(retried.map((item) => item.status), ["succeeded"]);
});

test("treats an idempotent duplicate response as successful", async () => {
  const result = await sendCaptureBatchesSequentially(
    [request("event-already-ingested")],
    states(1),
    async () => ({
      ok: true,
      status: 200,
      body: { data: { status: "duplicate", inserted_messages: 0, duplicate_messages: 1 } }
    }),
    () => {}
  );

  assert.equal(result[0].status, "succeeded");
  assert.match(result[0].detail, /idempotent/);
  assert.equal(result[0].insertedMessages, 0);
  assert.equal(result[0].duplicateMessages, 1);
});

test("marks network outcome unknown, stops sequence, and permits same-key retry", async () => {
  const requests = [request("uncertain-event"), request("must-not-send-yet")];
  const calls = [];
  const unknown = await sendCaptureBatchesSequentially(
    requests,
    states(2),
    async (item) => {
      calls.push(item.external_event_id);
      throw new Error("synthetic connection reset after request transmission");
    },
    () => {}
  );

  assert.deepEqual(calls, ["uncertain-event"]);
  assert.deepEqual(unknown.map((item) => item.status), ["unknown", "pending"]);

  const retryCalls = [];
  const retried = await sendCaptureBatchesSequentially(
    requests,
    unknown,
    async (item) => {
      retryCalls.push(item.external_event_id);
      return {
        ok: true,
        status: 200,
        body: { data: { status: "duplicate", inserted_messages: 0, duplicate_messages: 1 } }
      };
    },
    () => {},
    0
  );

  assert.deepEqual(retryCalls, ["uncertain-event", "must-not-send-yet"]);
  assert.equal(retryCalls[0], "uncertain-event");
  assert.deepEqual(retried.map((item) => item.status), ["succeeded", "succeeded"]);
});
