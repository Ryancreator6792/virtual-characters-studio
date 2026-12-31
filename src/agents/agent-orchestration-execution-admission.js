import { getAgent } from "./agent-registry.js";
import { evaluateVcsRoleDelegation, getVcsAgentOrganizationalRoleId } from "./agent-organizational-role-contracts.js";

const AUTONOMY_CLASSES = new Set([
  "read_only", "draft_only", "bounded_execution", "review_only", "approval_gated"
]);

function fail(message) {
  throw new Error("Orchestration execution admission: " + message);
}

function sameContract(left, right) {
  return Boolean(left && right &&
    left.requiredTool === right.requiredTool &&
    left.requiredPermission === right.requiredPermission &&
    left.autonomyClass === right.autonomyClass);
}

/**
 * Verifies whether one persisted orchestration assignment is eligible to enter
 * a future execution gateway. This is a read-only admission check: it never
 * claims a task, invokes a tool, dispatches work, or calls an AI provider.
 */
export function evaluateAgentOrchestrationExecutionAdmission({
  planReadback,
  progressReadback,
  assignmentReadback,
  assignmentEventsReadback,
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(now) || now < 0) {
    fail("a trusted non-negative timestamp is required.");
  }
  if (!planReadback || planReadback.integrity?.verified !== true ||
      planReadback.integrity?.readOnly !== true || !planReadback.plan) {
    fail("a verified read-only plan snapshot is required.");
  }
  const plan = planReadback.plan;
  if (typeof plan.id !== "string" || !plan.id ||
      typeof plan.deadlineAt !== "string" || !Array.isArray(plan.tasks)) {
    fail("the orchestration plan is invalid.");
  }
  if (!["planned", "running"].includes(plan.status)) {
    fail("the orchestration plan is not in an executable lifecycle state.");
  }
  const deadline = Date.parse(plan.deadlineAt);
  if (!Number.isFinite(deadline) || deadline <= now) {
    fail("the orchestration plan deadline has expired or is invalid.");
  }
  if (!progressReadback || progressReadback.integrity?.verified !== true ||
      progressReadback.integrity?.readOnly !== true ||
      progressReadback.planId !== plan.id ||
      !Number.isSafeInteger(progressReadback.eventVersion) ||
      progressReadback.eventVersion < 0 ||
      !Array.isArray(progressReadback.tasks) ||
      progressReadback.tasks.length !== plan.tasks.length) {
    fail("a matching verified read-only progress projection is required.");
  }
  if (!assignmentReadback || assignmentReadback.integrity?.verified !== true ||
      assignmentReadback.integrity?.readOnly !== true ||
      assignmentReadback.planId !== plan.id ||
      typeof assignmentReadback.assignmentId !== "string" ||
      typeof assignmentReadback.taskId !== "string" ||
      typeof assignmentReadback.agentId !== "string" ||
      typeof assignmentReadback.delegatorRoleId !== "string" ||
      typeof assignmentReadback.targetRoleId !== "string") {
    fail("a verified persisted assignment is required.");
  }
  if (!assignmentEventsReadback ||
      assignmentEventsReadback.integrity?.verified !== true ||
      assignmentEventsReadback.integrity?.readOnly !== true ||
      assignmentEventsReadback.planId !== plan.id ||
      !Array.isArray(assignmentEventsReadback.events)) {
    fail("a verified assignment audit stream is required.");
  }

  const task = plan.tasks.find(item => item?.taskId === assignmentReadback.taskId);
  if (!task) fail("the assigned task is absent from the verified plan.");
  const progressTasks = new Map();
  for (const item of progressReadback.tasks) {
    if (!item || typeof item.taskId !== "string" ||
        typeof item.status !== "string" || progressTasks.has(item.taskId)) {
      fail("the progress task projection is malformed.");
    }
    progressTasks.set(item.taskId, item.status);
  }
  if (progressTasks.size !== plan.tasks.length ||
      plan.tasks.some(item => !progressTasks.has(item.taskId))) {
    fail("the progress projection does not match the complete plan task graph.");
  }
  if (progressTasks.get(task.taskId) !== "planned") {
    fail("only a currently planned task may enter execution admission.");
  }
  if (task.requiresOwnerApproval === true ||
      progressTasks.get(task.taskId) === "owner_approval_required") {
    fail("owner approval is required; autonomous admission is prohibited.");
  }
  if (!Array.isArray(task.dependencies) ||
      task.dependencies.some(id => progressTasks.get(id) !== "completed")) {
    fail("all task dependencies must be completed before admission.");
  }

  if (!Number.isSafeInteger(task.maxAttempts) || task.maxAttempts < 1 || task.maxAttempts > 5) {
    fail("the task retry limit is invalid.");
  }
  const contract = task.executionContract;
  if (!contract || typeof contract.requiredTool !== "string" ||
      !contract.requiredTool.trim() ||
      typeof contract.requiredPermission !== "string" ||
      !contract.requiredPermission.trim() ||
      !AUTONOMY_CLASSES.has(contract.autonomyClass) ||
      !sameContract(contract, assignmentReadback.executionContract)) {
    fail("the assignment does not match the immutable task execution contract.");
  }
  if (task.assignedAgentId &&
      task.assignedAgentId !== assignmentReadback.agentId) {
    fail("the persisted agent conflicts with the immutable plan assignment.");
  }

  const agent = getAgent(assignmentReadback.agentId);
  if (!agent || !agent.enabled ||
      !agent.capabilities.includes(task.capability) ||
      !agent.allowedTools.includes(contract.requiredTool) ||
      !agent.permissions.includes(contract.requiredPermission) ||
      agent.autonomy !== contract.autonomyClass) {
    fail("the assigned agent no longer satisfies the live registry contract.");
  }

  const roleDelegation = evaluateVcsRoleDelegation({
    requesterRoleId: assignmentReadback.delegatorRoleId,
    targetRoleId: assignmentReadback.targetRoleId
  });
  if (!roleDelegation.allowed) {
    fail("the persisted organizational role delegation is missing, mismatched, or unauthorized.");
  }

  const expectedTargetRoleId = getVcsAgentOrganizationalRoleId(assignmentReadback.agentId);
  if (!expectedTargetRoleId || assignmentReadback.targetRoleId !== expectedTargetRoleId) {
    fail("the assigned agent no longer satisfies the live registry contract: organizational role binding mismatch.");
  }

  const matchingEvents = assignmentEventsReadback.events.filter(event =>
    event?.taskId === task.taskId
  );
  if (matchingEvents.length !== 1) {
    fail("exactly one assignment audit event is required for the task.");
  }
  const event = matchingEvents[0];
  if (event.planId !== plan.id ||
      event.assignmentId !== assignmentReadback.assignmentId ||
      event.agentId !== assignmentReadback.agentId ||
      event.delegatorRoleId !== assignmentReadback.delegatorRoleId ||
      event.targetRoleId !== assignmentReadback.targetRoleId ||
      event.idempotencyKey !== assignmentReadback.idempotencyKey ||
      !sameContract(event.executionContract, contract)) {
    fail("the assignment audit event does not match the persisted assignment.");
  }

  return {
    admitted: true,
    planId: plan.id,
    taskId: task.taskId,
    assignmentId: assignmentReadback.assignmentId,
    agentId: assignmentReadback.agentId,
    delegatorRoleId: assignmentReadback.delegatorRoleId,
    targetRoleId: assignmentReadback.targetRoleId,
    maxAttempts: task.maxAttempts,
    executionContract: {
      requiredTool: contract.requiredTool,
      requiredPermission: contract.requiredPermission,
      autonomyClass: contract.autonomyClass
    },
    verifiedProgressVersion: progressReadback.eventVersion,
    verifiedAssignmentEventSequence: event.sequence,
    safety: {
      readOnly: true,
      taskClaimed: false,
      dispatched: false,
      executed: false,
      toolInvoked: false,
      externalProviderCalls: false
    }
  };
}
