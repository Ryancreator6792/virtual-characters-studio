import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeQueueMessageBody,
  validatePreservedDlqMessages
} from "../scripts/replay-agent-queue-nonprod-dlq.mjs";

const runId = "52557183093";
const envelope = {
  eventId: `evt_vcs_duplicate_${runId}`,
  taskId: 108,
  idempotencyKey: `vcs-agent-queue-duplicate-delivery:${runId}`,
  eventType: "agent_task_dispatch",
  payloadJson: JSON.stringify({
    version: 1,
    taskId: 108,
    eventId: `evt_vcs_duplicate_${runId}`
  })
};

test("decodes a JSON object body", () => {
  assert.deepEqual(decodeQueueMessageBody(envelope), envelope);
});

test("decodes a plain JSON string body", () => {
  assert.deepEqual(decodeQueueMessageBody(JSON.stringify(envelope)), envelope);
});

test("decodes a base64-encoded JSON body", () => {
  assert.deepEqual(decodeQueueMessageBody(Buffer.from(JSON.stringify(envelope)).toString("base64")), envelope);
});

test("accepts exactly two distinct preserved copies of the fixed envelope", () => {
  const result = validatePreservedDlqMessages([
    { id: "message-a", body: envelope },
    { id: "message-b", body: JSON.stringify(envelope) }
  ]);
  assert.deepEqual(result, envelope);
});

test("refuses a DLQ inventory with a different message count", () => {
  assert.throws(() => validatePreservedDlqMessages([{ id: "one", body: envelope }]), /exactly two/);
});

test("refuses a message whose task identity differs", () => {
  const wrong = { ...envelope, taskId: 109 };
  assert.throws(() => validatePreservedDlqMessages([
    { id: "one", body: wrong }, { id: "two", body: wrong }
  ]), /identity does not match/);
});

test("refuses non-identical messages", () => {
  const other = { ...envelope, payloadJson: JSON.stringify({ version: 1, taskId: 108, eventId: "evt_other_event_id_000" }) };
  assert.throws(() => validatePreservedDlqMessages([
    { id: "one", body: envelope }, { id: "two", body: other }
  ]), /identity does not match|not byte-equivalent/);
});

test("refuses duplicate message references", () => {
  assert.throws(() => validatePreservedDlqMessages([
    { id: "same", body: envelope }, { id: "same", body: envelope }
  ]), /missing or duplicated/);
});
