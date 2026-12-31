import { validateVcsAgentRuntimeBindings } from "./agent-runtime-binding-contract.js";

function requiredDatabase(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
}
function rows(result) {
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Stored agent runtime binding readback is invalid.");
  }
  return result.results;
}
function project(row) {
  return {
    agentId: row.agent_id,
    runtimeAgentId: row.runtime_agent_id,
    roleId: row.role_id,
    identityRoleBindingVersion: row.identity_role_binding_version,
    status: row.status,
    createdAt: row.created_at
  };
}

/**
 * Reads the immutable runtime binding table and validates it against a verified
 * identity registry snapshot. The result is evidence, not execution authority.
 */
function requiredEventText(value, label, maxLength = 128) {
  if (typeof value !== "string" || !value || value.trim() !== value ||
      value.length > maxLength ||
      [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new Error("Stored runtime binding " + label + " is invalid.");
  }
  return value;
}
function projectLifecycle(binding, events) {
  let status = binding.status;
  let expectedSequence = 1;
  for (const event of events) {
    if (event.agent_id !== binding.agent_id || event.event_sequence !== expectedSequence ||
        event.event_type !== "status_changed" ||
        !["active", "disabled", "retired"].includes(event.status)) {
      throw new Error("Stored runtime binding lifecycle sequence is invalid.");
    }
    expectedSequence += 1;
    requiredEventText(event.actor, "event actor");
    requiredEventText(event.reason_code, "event reason");
    requiredEventText(event.created_at, "event timestamp", 40);
    if (event.status === status || status === "retired" ||
        (event.status === "active" && status !== "disabled")) {
      throw new Error("Stored runtime binding lifecycle transition is invalid.");
    }
    status = event.status;
  }
  return { ...binding, status };
}

/**
 * Reads immutable bindings and their append-only lifecycle events.
 * This validated read-only projection is not cryptographic proof or execution authority.
 */
export async function readVcsAgentRuntimeBindingSnapshot({
  db, identityRegistryReadback
} = {}) {
  requiredDatabase(db);
  const [bindingResult, eventResult] = await Promise.all([
    db.prepare(`
      SELECT agent_id, runtime_agent_id, role_id, identity_role_binding_version,
        status, created_at
      FROM agent_runtime_bindings ORDER BY agent_id ASC
    `).all(),
    db.prepare(`
      SELECT event_id, agent_id, event_sequence, event_type, status,
        actor, reason_code, created_at
      FROM agent_runtime_binding_events
      ORDER BY agent_id ASC, event_sequence ASC
    `).all()
  ]);
  const storedBindings = rows(bindingResult);
  const events = rows(eventResult);
  const knownIds = new Set(storedBindings.map(row => row.agent_id));
  if (events.some(event => !knownIds.has(event.agent_id))) {
    throw new Error("Runtime binding lifecycle event references an unknown binding.");
  }
  const records = storedBindings.map(row => project(projectLifecycle(
    row, events.filter(event => event.agent_id === row.agent_id)
  )));
  const validation = validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: { records, integrity: { verified: true, readOnly: true } }
  });
  if (!validation.ok) {
    throw new Error("Stored agent runtime binding registry is invalid: " + validation.reason);
  }
  return Object.freeze({
    records: validation.bindings,
    integrity: Object.freeze({ verified: true, readOnly: true }),
    safety: Object.freeze({
      persisted: true, mutated: false, lifecycleEventsProjected: true,
      tasksAssigned: false, tasksDispatched: false, executionAuthorized: false
    })
  });
}

/**
 * Inserts one immutable binding after validating the full proposed snapshot.
 * Existing identities/runtime IDs cannot be rebound or recycled.
 */
export async function registerVcsAgentRuntimeBinding({
  db, identityRegistryReadback, bindingReadback, binding
} = {}) {
  requiredDatabase(db);
  if (!binding || typeof binding !== "object") {
    throw new Error("A runtime binding record is required.");
  }
  const existing = bindingReadback?.records;
  if (!Array.isArray(existing)) {
    throw new Error("A verified runtime binding snapshot is required.");
  }
  const proposed = {
    ...binding,
    status: binding.status ?? "active"
  };
  const validation = validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: {
      integrity: bindingReadback.integrity,
      records: [...existing, proposed]
    }
  });
  if (!validation.ok) {
    throw new Error("Runtime binding admission denied: " + validation.reason);
  }
  const alreadyExists = existing.some(item =>
    item.agentId === proposed.agentId || item.runtimeAgentId === proposed.runtimeAgentId
  );
  if (alreadyExists) throw new Error("Runtime binding identity or runtime agent is already registered.");

  await db.prepare(`
    INSERT INTO agent_runtime_bindings (
      agent_id, runtime_agent_id, role_id, identity_role_binding_version,
      status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    proposed.agentId, proposed.runtimeAgentId, proposed.roleId,
    proposed.identityRoleBindingVersion, proposed.status, proposed.createdAt
  ).run();

  return Object.freeze({
    created: true,
    binding: validation.bindings.find(item => item.agentId === proposed.agentId),
    safety: Object.freeze({
      persisted: true,
      identityCreated: false,
      runtimeAgentCreated: false,
      credentialIssued: false,
      missionGranted: false,
      taskAssigned: false,
      taskDispatched: false,
      executionAuthorized: false
    })
  });
}
