import {
  buildChildTaskIdempotencyKey,
  createTaskRequestFingerprint
} from "./agent-task-recovery-policy.js";

import {
  getAgent,
  isAgentPermissionGranted
} from "./agent-registry.js";

const MAX_CHILDREN = 10;
const MAX_INPUT_LENGTH = 50000;
const MAX_EVENT_DETAILS_LENGTH = 4000;
const MAX_OUTBOX_PAYLOAD_LENGTH = 4000;

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required.`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum length.`);
  }
  return normalized;
}

function positiveId(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${field} must be a positive integer.`);
  }
  return value;
}

function optionalId(value, field) {
  if (value === null || value === undefined) return null;
  return positiveId(value, field);
}

function serializeObject(value, field, maxLength) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${field} must be a JSON object.`);
  }
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${field} must be JSON serializable.`);
  }
  if (typeof serialized !== "string" || serialized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum size.`);
  }
  return serialized;
}

async function sha256(value, cryptoProvider) {
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A Web Crypto SHA-256 implementation is required.");
  }
  const digest = await cryptoProvider.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

/**
 * Builds a deterministic, bounded fan-out plan without writing to D1.
 * The returned plan contains lease credentials and must remain server-side.
 */
export async function planAtomicAgentTaskFanOut({
  parentTask,
  creatorAgentId,
  leaseToken,
  leaseGeneration,
  stageKey,
  stageVersion = "1",
  contractVersion = "1",
  children,
  cryptoProvider = globalThis.crypto
} = {}) {
  const parentTaskId = positiveId(parentTask?.id, "parentTask.id");
  const parentAgentId = requiredText(parentTask?.agentId, "parentTask.agentId");
  const creatorId = requiredText(creatorAgentId, "creatorAgentId");
  const token = requiredText(leaseToken, "leaseToken", 128);
  if (token.length < 16) {
    throw new Error("leaseToken must contain at least 16 characters.");
  }
  if (!Number.isSafeInteger(leaseGeneration) || leaseGeneration < 1) {
    throw new Error("leaseGeneration must be a positive integer.");
  }

  const safeStageKey = requiredText(stageKey, "stageKey");
  const safeStageVersion = requiredText(stageVersion, "stageVersion", 64);
  const safeContractVersion = requiredText(contractVersion, "contractVersion", 64);

  if (!Array.isArray(children) || children.length < 1 || children.length > MAX_CHILDREN) {
    throw new Error(`children must contain between 1 and ${MAX_CHILDREN} items.`);
  }

  const creator = getAgent(creatorId);
  if (!creator || !creator.enabled || !isAgentPermissionGranted(creatorId, "create_task")) {
    throw new Error("Task orchestrator is not authorized to create child tasks.");
  }

  const parent = getAgent(parentAgentId);
  if (!parent || !parent.enabled) {
    throw new Error("Parent task agent is unavailable.");
  }

  const seen = new Set();
  const normalizedChildren = [];

  for (const [index, child] of children.entries()) {
    if (!child || typeof child !== "object" || Array.isArray(child)) {
      throw new Error(`children[${index}] must be an object.`);
    }

    const agentId = requiredText(child.agentId, `children[${index}].agentId`);
    const taskType = requiredText(child.taskType, `children[${index}].taskType`);
    const assignedAgent = getAgent(agentId);
    if (!assignedAgent || !assignedAgent.enabled) {
      throw new Error(`children[${index}] assigned agent is unavailable.`);
    }

    const inputDataJson = serializeObject(
      child.inputData,
      `children[${index}].inputData`,
      MAX_INPUT_LENGTH
    );
    const inputData = JSON.parse(inputDataJson);

    const priority = child.priority === undefined ? 5 : Number(child.priority);
    if (!Number.isInteger(priority) || priority < 1 || priority > 10) {
      throw new Error(`children[${index}].priority must be an integer from 1 to 10.`);
    }

    const projectId = optionalId(child.projectId ?? parentTask.projectId ?? null, `children[${index}].projectId`);
    const characterId = optionalId(child.characterId ?? parentTask.characterId ?? null, `children[${index}].characterId`);
    const contentId = optionalId(child.contentId ?? parentTask.contentId ?? null, `children[${index}].contentId`);

    const idempotencyScope = "workflow-child-v1";
    const idempotencyKey = buildChildTaskIdempotencyKey({
      parentTaskId,
      stageKey: safeStageKey,
      childAgentRole: agentId,
      childTaskType: taskType,
      contractVersion: safeContractVersion
    });

    if (seen.has(idempotencyKey)) {
      throw new Error("Fan-out plan contains duplicate child identities.");
    }
    seen.add(idempotencyKey);

    const request = {
      agentId,
      taskType,
      inputData,
      projectId,
      characterId,
      contentId
    };
    const requestFingerprint = await createTaskRequestFingerprint(request, cryptoProvider);
    const identityDigest = await sha256(`fanout:v1:${idempotencyScope}:${idempotencyKey}`, cryptoProvider);
    const eventId = `evt_v1_${identityDigest}`;
    const outboxDedupeKey = `dispatch_v1_${identityDigest}`;

    const eventDetails = JSON.stringify({
      source: "atomic_parent_child_fanout",
      parentTaskId,
      stageKey: safeStageKey,
      childAgentId: agentId,
      childTaskType: taskType
    });
    const outboxPayload = JSON.stringify({
      schemaVersion: "1",
      idempotencyScope,
      idempotencyKey,
      requestFingerprint
    });

    if (eventDetails.length > MAX_EVENT_DETAILS_LENGTH) {
      throw new Error("Event details exceed the maximum size.");
    }
    if (outboxPayload.length > MAX_OUTBOX_PAYLOAD_LENGTH) {
      throw new Error("Outbox payload exceeds the maximum size.");
    }
    if (outboxDedupeKey.length > 256) {
      throw new Error("Outbox dedupe key exceeds the maximum length.");
    }

    normalizedChildren.push({
      agentId,
      taskType,
      inputData,
      inputDataJson,
      projectId,
      characterId,
      contentId,
      priority,
      idempotencyScope,
      idempotencyKey,
      requestFingerprint,
      eventId,
      eventType: "child_task_queued",
      eventDetails,
      outboxDedupeKey,
      outboxEventType: "agent_task_dispatch",
      outboxPayload
    });
  }

  return {
    contractVersion: safeContractVersion,
    creatorAgentId: creatorId,
    parent: {
      taskId: parentTaskId,
      agentId: parentAgentId,
      leaseToken: token,
      leaseGeneration
    },
    stage: {
      key: safeStageKey,
      version: safeStageVersion
    },
    children: normalizedChildren
  };
}
