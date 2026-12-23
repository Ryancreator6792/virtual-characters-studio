const ENVELOPE_KEYS = Object.freeze([
  "eventId",
  "taskId",
  "idempotencyKey",
  "eventType",
  "payloadJson"
]);

const PAYLOAD_KEYS = Object.freeze(["version", "taskId", "eventId"]);
const MAX_PAYLOAD_LENGTH = 4000;

/**
 * Validates the versioned durable outbox envelope.
 * Payload identity must agree with the outer transport identity; the consumer
 * still reloads authorization and task data from trusted D1 state.
 */
export function validateAgentTaskDispatchEnvelope(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { valid: false, reason: "envelope_must_be_object" };
  }

  const keys = Object.keys(value).sort();
  const expected = [...ENVELOPE_KEYS].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) {
    return { valid: false, reason: "envelope_shape_invalid" };
  }

  if (
    typeof value.eventId !== "string" ||
    value.eventId.trim() !== value.eventId ||
    value.eventId.length < 16 ||
    value.eventId.length > 128
  ) {
    return { valid: false, reason: "event_id_invalid" };
  }
  if (!Number.isSafeInteger(value.taskId) || value.taskId < 1) {
    return { valid: false, reason: "task_id_invalid" };
  }
  if (
    typeof value.idempotencyKey !== "string" ||
    !value.idempotencyKey.trim() ||
    value.idempotencyKey.trim() !== value.idempotencyKey ||
    value.idempotencyKey.length > 256
  ) {
    return { valid: false, reason: "idempotency_key_invalid" };
  }
  if (value.eventType !== "agent_task_dispatch") {
    return { valid: false, reason: "event_type_unsupported" };
  }
  if (
    typeof value.payloadJson !== "string" ||
    value.payloadJson.length < 2 ||
    value.payloadJson.length > MAX_PAYLOAD_LENGTH
  ) {
    return { valid: false, reason: "payload_size_invalid" };
  }

  let payload;
  try {
    payload = JSON.parse(value.payloadJson);
  } catch {
    return { valid: false, reason: "payload_json_invalid" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, reason: "payload_must_be_object" };
  }

  const payloadKeys = Object.keys(payload).sort();
  const expectedPayloadKeys = [...PAYLOAD_KEYS].sort();
  if (payloadKeys.length !== expectedPayloadKeys.length ||
      payloadKeys.some((key, index) => key !== expectedPayloadKeys[index])) {
    return { valid: false, reason: "payload_shape_invalid" };
  }
  if (payload.version !== 1) {
    return { valid: false, reason: "payload_version_unsupported" };
  }
  if (payload.taskId !== value.taskId || payload.eventId !== value.eventId) {
    return { valid: false, reason: "payload_identity_mismatch" };
  }

  return {
    valid: true,
    message: Object.freeze({
      eventId: value.eventId,
      taskId: value.taskId,
      idempotencyKey: value.idempotencyKey,
      eventType: value.eventType,
      payload: Object.freeze({
        version: 1,
        taskId: payload.taskId,
        eventId: payload.eventId
      })
    })
  };
}
