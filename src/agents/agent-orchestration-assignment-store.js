import { getAgent } from "./agent-registry.js";
import { evaluateVcsRoleDelegation, getVcsAgentOrganizationalRoleId } from "./agent-organizational-role-contracts.js";

const AUTONOMY_CLASSES = new Set([
  "read_only", "draft_only", "bounded_execution", "review_only", "approval_gated"
]);

function requiredText(value, field, maxLength = 256) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(field + " is required.");
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(field + " exceeds the maximum length.");
  }
  return normalized;
}

function normalizeAssignment(row) {
  if (!row || typeof row.assignment_id !== "string" ||
      typeof row.plan_id !== "string" || typeof row.task_key !== "string" ||
      typeof row.agent_id !== "string" || typeof row.contract_json !== "string" ||
      typeof row.idempotency_key !== "string" || typeof row.assigned_by !== "string" ||
      typeof row.delegator_role_id !== "string" || typeof row.target_role_id !== "string") {
    throw new Error("Stored orchestration assignment is invalid.");
  }
  let contract;
  try { contract = JSON.parse(row.contract_json); } catch {
    throw new Error("Stored orchestration assignment contract is invalid.");
  }
  if (!contract || typeof contract !== "object" || Array.isArray(contract) ||
      typeof contract.requiredTool !== "string" ||
      typeof contract.requiredPermission !== "string" ||
      !AUTONOMY_CLASSES.has(contract.autonomyClass) ||
      row.required_tool !== contract.requiredTool ||
      row.required_permission !== contract.requiredPermission ||
      row.autonomy_class !== contract.autonomyClass) {
    throw new Error("Stored orchestration assignment contract is invalid.");
  }
  return {
    assignmentId: row.assignment_id,
    planId: row.plan_id,
    taskId: row.task_key,
    agentId: row.agent_id,
    executionContract: contract,
    idempotencyKey: row.idempotency_key,
    assignedBy: row.assigned_by,
    delegatorRoleId: row.delegator_role_id,
    targetRoleId: row.target_role_id,
    reasonCode: row.reason_code,
    createdAt: row.created_at,
    integrity: { verified: true, readOnly: true }
  };
}

function assertReadbacks({ planReadback, progressReadback, readinessReadback }) {
  if (!planReadback || planReadback.integrity?.verified !== true ||
      planReadback.integrity?.readOnly !== true || !planReadback.plan) {
    throw new Error("A verified read-only plan snapshot is required.");
  }
  const plan = planReadback.plan;
  if (typeof plan.id !== "string" || !Array.isArray(plan.tasks) ||
      !progressReadback || progressReadback.integrity?.verified !== true ||
      progressReadback.integrity?.readOnly !== true ||
      progressReadback.planId !== plan.id ||
      !Array.isArray(progressReadback.tasks) ||
      !Number.isSafeInteger(progressReadback.eventVersion) ||
      progressReadback.eventVersion < 0) {
    throw new Error("A matching verified read-only progress projection is required.");
  }
  if (!readinessReadback || readinessReadback.planId !== plan.id ||
      !Array.isArray(readinessReadback.decisions) ||
      readinessReadback.safety?.readOnly !== true ||
      readinessReadback.safety?.automaticAssignment !== false ||
      readinessReadback.safety?.automaticExecution !== false) {
    throw new Error("A matching read-only assignment readiness result is required.");
  }
  if (progressReadback.tasks.length !== plan.tasks.length ||
      progressReadback.tasks.some((task, index) =>
        !task || task.taskId !== plan.tasks[index]?.taskId ||
        typeof task.status !== "string")) {
    throw new Error("Progress projection does not match the plan task graph.");
  }
  return { plan, statuses: new Map(progressReadback.tasks.map(task => [task.taskId, task.status])) };
}

/**
 * Persists one contract-verified task assignment.
 * This function never invokes tools, dispatches a task, or executes agent work.
 */
export async function assignAgentToOrchestrationTask({
  db,
  planReadback,
  progressReadback,
  readinessReadback,
  taskId,
  agentId,
  idempotencyKey,
  assignedBy = "system_orchestrator",
  delegatorRoleId,
  reasonCode = "contract_verified_assignment",
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
  const id = requiredText(taskId, "taskId", 96);
  const selectedAgentId = requiredText(agentId, "agentId", 96);
  const key = requiredText(idempotencyKey, "idempotencyKey");
  const actor = requiredText(assignedBy, "assignedBy", 128);
  const requesterRoleId = requiredText(delegatorRoleId, "delegatorRoleId", 128);
  const targetRoleId = getVcsAgentOrganizationalRoleId(selectedAgentId);
  if (!targetRoleId) throw new Error("Selected agent has no registered organizational role.");
  const delegation = evaluateVcsRoleDelegation({ requesterRoleId, targetRoleId });
  if (!delegation.allowed) throw new Error("Organizational role delegation denied: " + delegation.reason);
  const requesterRoleId = requiredText(delegatorRoleId, "delegatorRoleId", 128);
  const targetRoleId = getVcsAgentOrganizationalRoleId(selectedAgentId);
  if (!targetRoleId) throw new Error("Selected agent has no registered organizational role.");
  const delegation = evaluateVcsRoleDelegation({ requesterRoleId, targetRoleId });
  if (!delegation.allowed) throw new Error("Organizational role delegation denied: " + delegation.reason);
  const reason = requiredText(reasonCode, "reasonCode", 128);
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    throw new Error("A secure UUID provider is required.");
  }

  const { plan, statuses } = assertReadbacks({ planReadback, progressReadback, readinessReadback });
  const task = plan.tasks.find(item => item.taskId === id);
  if (!task) throw new Error("Task does not exist in the verified plan.");
  if (task.requiresOwnerApproval || statuses.get(id) === "owner_approval_required") {
    throw new Error("Owner approval is required; autonomous assignment is prohibited.");
  }
  if (statuses.get(id) !== "planned") {
    throw new Error("Only a currently planned task can be assigned.");
  }
  if (!Array.isArray(task.dependencies) ||
      task.dependencies.some(dependency => typeof dependency !== "string" ||
        statuses.get(dependency) !== "completed")) {
    throw new Error("Task dependencies must be completed before assignment.");
  }
  const contract = task.executionContract;
  if (!contract || typeof contract.requiredTool !== "string" ||
      typeof contract.requiredPermission !== "string" ||
      !AUTONOMY_CLASSES.has(contract.autonomyClass)) {
    throw new Error("An explicit valid execution contract is required.");
  }
  if (task.assignedAgentId && task.assignedAgentId !== selectedAgentId) {
    throw new Error("Selected agent conflicts with the immutable plan assignment.");
  }

  const decision = readinessReadback.decisions.find(item => item.taskId === id);
  if (!decision || decision.readiness !== "candidate_ready_for_assignment_review" ||
      !Array.isArray(decision.candidateAgentIds) ||
      !decision.candidateAgentIds.includes(selectedAgentId)) {
    throw new Error("Selected agent is not a verified assignment candidate.");
  }
  const agent = getAgent(selectedAgentId);
  if (!agent || !agent.enabled ||
      !agent.capabilities.includes(task.capability) ||
      !agent.allowedTools.includes(contract.requiredTool) ||
      !agent.permissions.includes(contract.requiredPermission) ||
      agent.autonomy !== contract.autonomyClass) {
    throw new Error("Selected agent does not satisfy the current execution contract.");
  }

  const contractJson = JSON.stringify({
    requiredTool: contract.requiredTool,
    requiredPermission: contract.requiredPermission,
    autonomyClass: contract.autonomyClass
  });
  const existing = await db.prepare(`
    SELECT assignment_id, plan_id, task_key, agent_id, required_tool,
      required_permission, autonomy_class, contract_json, idempotency_key,
      assigned_by, reason_code, delegator_role_id, target_role_id, created_at
    FROM agent_orchestration_assignments
    WHERE plan_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(plan.id, key).first();
  if (existing) {
    const normalized = normalizeAssignment(existing);
    if (normalized.taskId !== id || normalized.agentId !== selectedAgentId ||
        normalized.assignedBy !== actor || normalized.reasonCode !== reason ||
        normalized.delegatorRoleId !== requesterRoleId || normalized.targetRoleId !== targetRoleId ||
        existing.contract_json !== contractJson) {
      throw new Error("Idempotency key conflict: assignment request does not match.");
    }
    return { created: false, reused: true, assignment: normalized,
      safety: { dispatched: false, executed: false, externalProviderCalls: false } };
  }

  const assignmentId = cryptoProvider.randomUUID();
  if (typeof assignmentId !== "string" || !/^[0-9a-f-]{36}$/i.test(assignmentId)) {
    throw new Error("Secure assignment identity generation failed.");
  }
  const insert = db.prepare(`
    INSERT INTO agent_orchestration_assignments (
      assignment_id, plan_id, task_key, agent_id, required_tool,
      required_permission, autonomy_class, contract_json, idempotency_key,
      assigned_by, reason_code, delegator_role_id, target_role_id
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM agent_orchestration_plans WHERE id = ?
    )
    AND EXISTS (
      SELECT 1 FROM agent_orchestration_tasks
      WHERE plan_id = ? AND task_key = ? AND status = 'planned'
        AND requires_owner_approval = 0
    )
    AND NOT EXISTS (
      SELECT 1 FROM agent_orchestration_assignments
      WHERE plan_id = ? AND task_key = ?
    )
  `).bind(
    assignmentId, plan.id, id, selectedAgentId, contract.requiredTool,
    contract.requiredPermission, contract.autonomyClass, contractJson, key,
    actor, reason, requesterRoleId, targetRoleId, plan.id, plan.id, id, plan.id, id
  );
  await db.batch([insert]);

  const stored = await db.prepare(`
    SELECT assignment_id, plan_id, task_key, agent_id, required_tool,
      required_permission, autonomy_class, contract_json, idempotency_key,
      assigned_by, reason_code, delegator_role_id, target_role_id, created_at
    FROM agent_orchestration_assignments
    WHERE plan_id = ? AND task_key = ? LIMIT 1
  `).bind(plan.id, id).first();
  if (!stored) {
    throw new Error("Assignment persistence was not accepted; task state or assignment may have changed.");
  }
  const assignment = normalizeAssignment(stored);
  if (assignment.assignmentId !== assignmentId ||
      assignment.agentId !== selectedAgentId ||
      stored.contract_json !== contractJson ||
      assignment.idempotencyKey !== key ||
      assignment.delegatorRoleId !== requesterRoleId || assignment.targetRoleId !== targetRoleId) {
    throw new Error("Persisted assignment does not match the requested assignment.");
  }
  return { created: true, reused: false, assignment,
    safety: { dispatched: false, executed: false, externalProviderCalls: false } };
}

/** Reads one assignment without changing durable state. */
export async function getAgentOrchestrationAssignment({ db, planId, taskId } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const plan = requiredText(planId, "planId");
  const task = requiredText(taskId, "taskId", 96);
  const row = await db.prepare(`
    SELECT assignment_id, plan_id, task_key, agent_id, required_tool,
      required_permission, autonomy_class, contract_json, idempotency_key,
      assigned_by, reason_code, created_at
    FROM agent_orchestration_assignments
    WHERE plan_id = ? AND task_key = ? LIMIT 1
  `).bind(plan, task).first();
  return row ? normalizeAssignment(row) : null;
}
