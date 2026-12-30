const AUTONOMY_CLASSES = new Set([
  "read_only", "draft_only", "bounded_execution", "review_only", "approval_gated"
]);

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(field + " is required.");
  }
  return value.trim();
}

function normalizeEvent(row, expectedSequence) {
  if (!row || typeof row.event_id !== "string" || !row.event_id ||
      typeof row.plan_id !== "string" || !row.plan_id ||
      typeof row.task_key !== "string" || !row.task_key ||
      typeof row.assignment_id !== "string" || !row.assignment_id ||
      !Number.isSafeInteger(row.event_sequence) ||
      row.event_sequence !== expectedSequence ||
      row.event_type !== "assignment_created" ||
      typeof row.agent_id !== "string" || !row.agent_id ||
      typeof row.actor !== "string" || !row.actor ||
      typeof row.reason_code !== "string" || !row.reason_code ||
      typeof row.contract_json !== "string" ||
      typeof row.idempotency_key !== "string" || !row.idempotency_key ||
      typeof row.delegator_role_id !== "string" || !row.delegator_role_id ||
      typeof row.target_role_id !== "string" || !row.target_role_id) {
    throw new Error("Stored assignment audit event is invalid or out of sequence.");
  }
  let contract;
  try { contract = JSON.parse(row.contract_json); } catch {
    throw new Error("Stored assignment audit contract is invalid.");
  }
  if (!contract || typeof contract !== "object" || Array.isArray(contract) ||
      typeof contract.requiredTool !== "string" || !contract.requiredTool ||
      typeof contract.requiredPermission !== "string" || !contract.requiredPermission ||
      !AUTONOMY_CLASSES.has(contract.autonomyClass)) {
    throw new Error("Stored assignment audit contract is invalid.");
  }
  return {
    eventId: row.event_id,
    planId: row.plan_id,
    taskId: row.task_key,
    assignmentId: row.assignment_id,
    sequence: row.event_sequence,
    type: row.event_type,
    agentId: row.agent_id,
    actor: row.actor,
    delegatorRoleId: row.delegator_role_id,
    targetRoleId: row.target_role_id,
    delegatorRoleId: row.delegator_role_id,
    targetRoleId: row.target_role_id,
    reasonCode: row.reason_code,
    executionContract: contract,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at
  };
}

/**
 * Reads the append-only assignment audit stream.
 * Assignment audit rows are created by a database trigger in the same
 * transaction as the assignment insert; this function performs SELECT only.
 */
export async function listAgentOrchestrationAssignmentEvents({ db, planId } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const id = requiredText(planId, "planId");
  const result = await db.prepare(`
    SELECT event_id, plan_id, task_key, assignment_id, event_sequence,
      event_type, agent_id, actor, reason_code, contract_json,
      idempotency_key, delegator_role_id, target_role_id, created_at
    FROM agent_orchestration_assignment_events
    WHERE plan_id = ?
    ORDER BY event_sequence ASC
  `).bind(id).all();
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Assignment audit stream could not be read.");
  }
  const events = result.results.map((row, index) => normalizeEvent(row, index + 1));
  if (events.some(event => event.planId !== id)) {
    throw new Error("Assignment audit stream contains a foreign plan event.");
  }
  return {
    planId: id,
    eventCount: events.length,
    events,
    integrity: { verified: true, readOnly: true }
  };
}
