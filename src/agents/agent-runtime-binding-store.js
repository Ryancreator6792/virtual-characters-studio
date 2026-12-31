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
export async function readVcsAgentRuntimeBindingSnapshot({
  db, identityRegistryReadback
} = {}) {
  requiredDatabase(db);
  const result = await db.prepare(`
    SELECT agent_id, runtime_agent_id, role_id, identity_role_binding_version,
      status, created_at
    FROM agent_runtime_bindings
    ORDER BY agent_id ASC
  `).all();
  const records = rows(result).map(project);
  const validation = validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: {
      records,
      integrity: { verified: true, readOnly: true }
    }
  });
  if (!validation.ok) {
    throw new Error("Stored agent runtime binding registry is invalid: " + validation.reason);
  }
  return Object.freeze({
    records: validation.bindings,
    integrity: Object.freeze({ verified: true, readOnly: true }),
    safety: Object.freeze({
      persisted: true,
      mutated: false,
      tasksAssigned: false,
      tasksDispatched: false,
      executionAuthorized: false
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
