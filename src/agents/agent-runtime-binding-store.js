import { validateVcsAgentRuntimeBindings } from "./agent-runtime-binding-contract.js";
import { readVcsAgentIdentityRegistrySnapshot } from "./agent-identity-registry-store.js";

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
/**
 * Registers one immutable runtime binding using fresh database-authoritative
 * identity and binding snapshots. Caller-supplied snapshots are never trusted.
 * The conditional INSERT rechecks identity role/version/status and uniqueness
 * at the persistence boundary to fail closed on stale readbacks and races.
 */
export async function registerVcsAgentRuntimeBinding({
  db, binding, now = new Date().toISOString()
} = {}) {
  requiredDatabase(db);
  if (!binding || typeof binding !== "object" || Array.isArray(binding)) {
    throw new Error("A runtime binding record is required.");
  }
  if (typeof now !== "string" || !Number.isFinite(Date.parse(now))) {
    throw new Error("A valid runtime binding registration timestamp is required.");
  }

  const proposed = { ...binding, status: binding.status ?? "active", createdAt: binding.createdAt ?? now };
  const identityRegistryReadback = await readVcsAgentIdentityRegistrySnapshot({ db });
  const bindingReadback = await readVcsAgentRuntimeBindingSnapshot({
    db, identityRegistryReadback
  });
  const validation = validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: {
      integrity: bindingReadback.integrity,
      records: [...bindingReadback.records, proposed]
    }
  });
  if (!validation.ok) {
    throw new Error("Runtime binding admission denied: " + validation.reason);
  }

  const insertResult = await db.prepare(`
    INSERT INTO agent_runtime_bindings (
      agent_id, runtime_agent_id, role_id, identity_role_binding_version,
      status, created_at
    )
    SELECT ?, ?, ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM agent_identity_registry identity
      WHERE identity.agent_id = ?
        AND COALESCE((
          SELECT role_id FROM agent_identity_events
          WHERE agent_id = identity.agent_id AND event_type = 'role_bound'
          ORDER BY event_sequence DESC LIMIT 1
        ), identity.initial_role_id) = ?
        AND COALESCE((
          SELECT role_binding_version FROM agent_identity_events
          WHERE agent_id = identity.agent_id AND event_type = 'role_bound'
          ORDER BY event_sequence DESC LIMIT 1
        ), 1) = ?
        AND COALESCE((
          SELECT status FROM agent_identity_events
          WHERE agent_id = identity.agent_id AND event_type = 'status_changed'
          ORDER BY event_sequence DESC LIMIT 1
        ), 'active') = 'active'
    )
    AND NOT EXISTS (
      SELECT 1 FROM agent_runtime_bindings
      WHERE agent_id = ? OR runtime_agent_id = ?
    )
  `).bind(
    proposed.agentId, proposed.runtimeAgentId, proposed.roleId,
    proposed.identityRoleBindingVersion, proposed.status, proposed.createdAt,
    proposed.agentId, proposed.roleId, proposed.identityRoleBindingVersion,
    proposed.agentId, proposed.runtimeAgentId
  ).run();

  if (!insertResult || insertResult.success === false ||
      (Number.isSafeInteger(insertResult.meta?.changes) && insertResult.meta.changes !== 1)) {
    throw new Error("Runtime binding persistence conflict: identity changed or binding is already registered.");
  }

  const refreshedRegistry = await readVcsAgentIdentityRegistrySnapshot({ db });
  const refreshedBindings = await readVcsAgentRuntimeBindingSnapshot({
    db, identityRegistryReadback: refreshedRegistry
  });
  const persisted = refreshedBindings.records.find(item => item.agentId === proposed.agentId);
  if (!persisted || persisted.runtimeAgentId !== proposed.runtimeAgentId ||
      persisted.roleId !== proposed.roleId ||
      persisted.identityRoleBindingVersion !== proposed.identityRoleBindingVersion) {
    throw new Error("Persisted runtime binding does not match the validated registration.");
  }

  return Object.freeze({
    created: true,
    binding: persisted,
    safety: Object.freeze({
      persisted: true,
      databaseAuthoritativeReadback: true,
      staleCallerSnapshotsIgnored: true,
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
