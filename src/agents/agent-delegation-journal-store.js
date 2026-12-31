import { evaluateVcsAgentDelegationAdmission } from "./agent-delegation-admission.js";

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value ||
      value.length > maxLength || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(field + " is invalid.");
  }
  return value;
}

function normalizeHandoff(row) {
  if (!row || typeof row.handoff_id !== "string" ||
      typeof row.mission_id !== "string" ||
      typeof row.root_mission_id !== "string" ||
      typeof row.delegator_agent_id !== "string" ||
      typeof row.delegator_role_id !== "string" ||
      !Number.isSafeInteger(row.delegator_role_binding_version) ||
      typeof row.target_agent_id !== "string" ||
      typeof row.target_role_id !== "string" ||
      !Number.isSafeInteger(row.target_role_binding_version) ||
      typeof row.delegator_scope !== "string" ||
      typeof row.target_scope !== "string" ||
      typeof row.idempotency_key !== "string" ||
      typeof row.reason_code !== "string" ||
      row.state !== "admitted" ||
      typeof row.created_at !== "string") {
    throw new Error("Stored delegation journal record is invalid.");
  }
  return {
    handoffId: row.handoff_id,
    missionId: row.mission_id,
    rootMissionId: row.root_mission_id,
    parentTaskId: row.parent_task_id ?? null,
    delegatorAgentId: row.delegator_agent_id,
    delegatorRoleId: row.delegator_role_id,
    delegatorRoleBindingVersion: row.delegator_role_binding_version,
    targetAgentId: row.target_agent_id,
    targetRoleId: row.target_role_id,
    targetRoleBindingVersion: row.target_role_binding_version,
    delegatorScope: row.delegator_scope,
    targetScope: row.target_scope,
    idempotencyKey: row.idempotency_key,
    reasonCode: row.reason_code,
    state: row.state,
    createdAt: row.created_at
  };
}

const SELECT_COLUMNS = `handoff_id, mission_id, root_mission_id, parent_task_id,
  delegator_agent_id, delegator_role_id, delegator_role_binding_version,
  target_agent_id, target_role_id, target_role_binding_version, delegator_scope, target_scope,
  idempotency_key, reason_code, state, created_at`;

/**
 * Persists an admitted delegation handoff in an append-only journal.
 * Admission is recomputed from the verified principal and read-only snapshots.
 * This records the handoff only: it never assigns, dispatches, or executes work.
 */
export async function createVcsAgentDelegationHandoff({
  db,
  registryReadback,
  verifiedDelegatorPrincipal,
  missionReadback,
  targetAgentId,
  parentTaskId = null,
  delegatorScope = "mission:delegate",
  targetScope = "mission:accept_delegation",
  idempotencyKey,
  reasonCode = "authorized_internal_delegation",
  now = Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
  const key = requiredText(idempotencyKey, "idempotencyKey");
  const reason = requiredText(reasonCode, "reasonCode");
  const parent = parentTaskId === null ? null : requiredText(parentTaskId, "parentTaskId", 96);
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    throw new Error("A secure UUID provider is required.");
  }

  const admission = evaluateVcsAgentDelegationAdmission({
    registryReadback, verifiedDelegatorPrincipal, missionReadback,
    targetAgentId, delegatorScope, targetScope, now
  });
  if (!admission.admitted) {
    throw new Error("Delegation admission denied: " + admission.reason);
  }
  const mission = missionReadback.mission;
  const rootMissionId = mission.rootMissionId === undefined
    ? admission.missionId
    : requiredText(mission.rootMissionId, "rootMissionId");
  const existing = await db.prepare(`
    SELECT ${SELECT_COLUMNS} FROM agent_delegation_handoff_journal
    WHERE mission_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(admission.missionId, key).first();
  if (existing) {
    const handoff = normalizeHandoff(existing);
    if (handoff.rootMissionId !== rootMissionId ||
        handoff.parentTaskId !== parent ||
        handoff.delegatorAgentId !== admission.delegatorAgentId ||
        handoff.delegatorRoleId !== admission.delegatorRoleId ||
        handoff.delegatorRoleBindingVersion !== admission.delegatorRoleBindingVersion ||
        handoff.targetAgentId !== admission.targetAgentId ||
        handoff.targetRoleId !== admission.targetRoleId ||
        handoff.targetRoleBindingVersion !== admission.targetRoleBindingVersion ||
        handoff.delegatorScope !== admission.delegatorScope ||
        handoff.targetScope !== admission.targetScope ||
        handoff.reasonCode !== reason) {
      throw new Error("Idempotency key conflict: delegation handoff does not match.");
    }
    return {
      created: false, reused: true, handoff,
      safety: { admitted: true, dispatched: false, assigned: false, executed: false, externalProviderCalls: false }
    };
  }

  const handoffId = cryptoProvider.randomUUID();
  if (typeof handoffId !== "string" || !/^[0-9a-f-]{36}$/i.test(handoffId)) {
    throw new Error("Secure handoff identity generation failed.");
  }
  await db.batch([db.prepare(`
    INSERT INTO agent_delegation_handoff_journal (
      handoff_id, mission_id, root_mission_id, parent_task_id,
      delegator_agent_id, delegator_role_id, delegator_role_binding_version,
      target_agent_id, target_role_id, target_role_binding_version, delegator_scope, target_scope,
      idempotency_key, reason_code, state
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admitted')
  `).bind(
    handoffId, admission.missionId, rootMissionId, parent,
    admission.delegatorAgentId, admission.delegatorRoleId,
    admission.delegatorRoleBindingVersion, admission.targetAgentId,
    admission.targetRoleId, admission.targetRoleBindingVersion,
    admission.delegatorScope, admission.targetScope,
    key, reason
  )]);

  const stored = await db.prepare(`
    SELECT ${SELECT_COLUMNS} FROM agent_delegation_handoff_journal
    WHERE mission_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(admission.missionId, key).first();
  if (!stored) throw new Error("Delegation handoff persistence was not accepted.");
  const handoff = normalizeHandoff(stored);
  if (handoff.handoffId !== handoffId || handoff.targetAgentId !== admission.targetAgentId ||
      handoff.delegatorAgentId !== admission.delegatorAgentId) {
    throw new Error("Persisted delegation handoff does not match the admitted request.");
  }
  return {
    created: true, reused: false, handoff,
    safety: { admitted: true, dispatched: false, assigned: false, executed: false, externalProviderCalls: false }
  };
}

/** Reads the durable delegation journal; no state is changed. */
export async function listVcsAgentDelegationHandoffs({ db, missionId } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  const id = requiredText(missionId, "missionId");
  const result = await db.prepare(`
    SELECT ${SELECT_COLUMNS} FROM agent_delegation_handoff_journal
    WHERE mission_id = ? ORDER BY created_at ASC, handoff_id ASC
  `).bind(id).all();
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Delegation handoff journal could not be read.");
  }
  const handoffs = result.results.map(normalizeHandoff);
  if (handoffs.some(item => item.missionId !== id)) {
    throw new Error("Delegation journal contains a foreign mission record.");
  }
  return {
    missionId: id, handoffCount: handoffs.length, handoffs,
    integrity: { verified: true, readOnly: true },
    safety: { dispatched: false, assigned: false, executed: false }
  };
}
