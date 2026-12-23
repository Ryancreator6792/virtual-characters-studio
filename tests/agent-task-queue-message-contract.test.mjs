import test from "node:test";
import assert from "node:assert/strict";
import { validateAgentTaskDispatchEnvelope } from "../src/agents/agent-task-queue-message-contract.js";

function validEnvelope(overrides = {}) {
  return {
    eventId: "evt_contract_test_0001",
    taskId: 42,
    idempotencyKey: "task:42:dispatch:v1",
    eventType: "agent_task_dispatch",
    payloadJson: JSON.stringify({ version: 1, taskId: 42, eventId: "evt_contract_test_0001" }),
    ...overrides
  };
}

test("accepts the exact version 1 outbox dispatcher envelope", () => {
  const result = validateAgentTaskDispatchEnvelope(validEnvelope());
  assert.equal(result.valid, true);
  assert.deepEqual(result.message, {
    eventId: "evt_contract_test_0001",
    taskId: 42,
    idempotencyKey: "task:42:dispatch:v1",
    eventType: "agent_task_dispatch",
    payload: { version: 1, taskId: 42, eventId: "evt_contract_test_0001" }
  });
  assert.equal(Object.isFrozen(result.message), true);
  assert.equal(Object.isFrozen(result.message.payload), true);
});

test("rejects null, arrays, and non-object envelopes", () => {
  for (const value of [null, [], "message", 42]) {
    assert.equal(validateAgentTaskDispatchEnvelope(value).reason, "envelope_must_be_object");
  }
});

test("rejects missing and unexpected envelope fields", () => {
  const missing = validEnvelope();
  delete missing.idempotencyKey;
  assert.equal(validateAgentTaskDispatchEnvelope(missing).reason, "envelope_shape_invalid");

  assert.equal(
    validateAgentTaskDispatchEnvelope(validEnvelope({ agentId: "system_observer" })).reason,
    "envelope_shape_invalid"
  );
});

test("rejects invalid event and task identities", () => {
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ eventId: "short" })).reason, "event_id_invalid");
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ taskId: 0 })).reason, "task_id_invalid");
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ taskId: 1.5 })).reason, "task_id_invalid");
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ idempotencyKey: " " })).reason, "idempotency_key_invalid");
});

test("rejects unsupported event types", () => {
  assert.equal(
    validateAgentTaskDispatchEnvelope(validEnvelope({ eventType: "arbitrary_execution" })).reason,
    "event_type_unsupported"
  );
});

test("rejects malformed, oversized, non-object, and extended payloads", () => {
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ payloadJson: "{invalid}" })).reason, "payload_json_invalid");
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ payloadJson: "x".repeat(4001) })).reason, "payload_size_invalid");
  assert.equal(validateAgentTaskDispatchEnvelope(validEnvelope({ payloadJson: "[]" })).reason, "payload_must_be_object");
  assert.equal(
    validateAgentTaskDispatchEnvelope(validEnvelope({ payloadJson: JSON.stringify({ version: 1, taskId: 42 }) })).reason,
    "payload_shape_invalid"
  );
});

test("rejects unsupported payload versions", () => {
  for (const version of [0, 2, "1", null]) {
    assert.equal(
      validateAgentTaskDispatchEnvelope(validEnvelope({ payloadJson: JSON.stringify({ version, taskId: 42, eventId: "evt_contract_test_0001" }) })).reason,
      "payload_version_unsupported"
    );
  }
});

test("rejects payload task or event identity that differs from the outer envelope", () => {
  assert.equal(
    validateAgentTaskDispatchEnvelope(validEnvelope({
      payloadJson: JSON.stringify({ version: 1, taskId: 99, eventId: "evt_contract_test_0001" })
    })).reason,
    "payload_identity_mismatch"
  );
  assert.equal(
    validateAgentTaskDispatchEnvelope(validEnvelope({
      payloadJson: JSON.stringify({ version: 1, taskId: 42, eventId: "evt_other_event_0001" })
    })).reason,
    "payload_identity_mismatch"
  );
});
