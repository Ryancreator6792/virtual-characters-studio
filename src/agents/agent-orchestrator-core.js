import { listAgents } from "./agent-registry.js";

export const ORCHESTRATOR_PLAN_VERSION = "1.0.0";
export const ORCHESTRATOR_LIMITS = Object.freeze({
  maxTasks: 50,
  maxGoalLength: 2000,
  maxTaskIdLength: 96,
  maxCapabilityLength: 96,
  maxDependenciesPerTask: 20,
  maxFilePathsPerTask: 20,
  maxFilePathLength: 240,
  maxBudgetUnits: 100000,
  maxDurationMs: 7 * 24 * 60 * 60 * 1000
});

const AUTONOMY_CLASSES = new Set([
  "read_only", "draft_only", "bounded_execution", "review_only", "approval_gated"
]);

const RESTRICTED_ACTIONS = new Set([
  "production_deploy",
  "secret_change",
  "destructive_data_change",
  "external_publish",
  "external_communication",
  "payment",
  "material_spend",
  "access_control_change",
  "ownership_change"
]);

function requiredText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(field + " is required.");
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(field + " exceeds the maximum length.");
  }
  return normalized;
}

function safeInteger(value, field, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(field + " is outside the supported range.");
  }
  return value;
}

function normalizeFilePath(value, field) {
  if (typeof value !== "string" || !value || value.trim() !== value ||
      value.length > ORCHESTRATOR_LIMITS.maxFilePathLength ||
      value.startsWith("/") || value.includes("\\") ||
      [...value].some(character => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })) {
    throw new Error(field + " must be a canonical repository-relative path.");
  }
  const segments = value.split("/");
  if (segments.some(segment => !segment || segment === "." || segment === "..")) {
    throw new Error(field + " must not contain empty, dot, or parent segments.");
  }
  return value;
}
function normalizeTask(task, index) {
  if (!task || typeof task !== "object" || Array.isArray(task)) {
    throw new Error("tasks[" + index + "] must be an object.");
  }
  const id = requiredText(task.id, "tasks[" + index + "].id", ORCHESTRATOR_LIMITS.maxTaskIdLength);
  const capability = requiredText(task.capability, "tasks[" + index + "].capability", ORCHESTRATOR_LIMITS.maxCapabilityLength);
  const dependencies = task.dependencies ?? [];
  if (!Array.isArray(dependencies) || dependencies.length > ORCHESTRATOR_LIMITS.maxDependenciesPerTask) {
    throw new Error("Task dependencies are invalid.");
  }
  const normalizedDependencies = dependencies.map((dependency, dependencyIndex) =>
    requiredText(dependency, "tasks[" + index + "].dependencies[" + dependencyIndex + "]", ORCHESTRATOR_LIMITS.maxTaskIdLength)
  );
  if (new Set(normalizedDependencies).size !== normalizedDependencies.length) {
    throw new Error("Task dependencies must be unique.");
  }
  const filePaths = task.filePaths ?? [];
  if (!Array.isArray(filePaths) || filePaths.length > ORCHESTRATOR_LIMITS.maxFilePathsPerTask) {
    throw new Error("Task file paths are invalid.");
  }
  const normalizedFilePaths = filePaths.map((filePath, filePathIndex) =>
    normalizeFilePath(filePath, "tasks[" + index + "].filePaths[" + filePathIndex + "]")
  );
  if (new Set(normalizedFilePaths).size !== normalizedFilePaths.length) {
    throw new Error("Task file paths must be unique.");
  }
  const estimatedCostUnits = safeInteger(task.estimatedCostUnits ?? 0, "estimatedCostUnits", 0, ORCHESTRATOR_LIMITS.maxBudgetUnits);
  const maxAttempts = safeInteger(task.maxAttempts ?? 1, "maxAttempts", 1, 5);
  const action = task.action === undefined || task.action === null
    ? null
    : requiredText(task.action, "action", 96);
  let executionContract = null;
  if (task.executionContract !== undefined && task.executionContract !== null) {
    const contract = task.executionContract;
    if (!contract || typeof contract !== "object" || Array.isArray(contract)) {
      throw new Error("executionContract must be an object.");
    }
    const requiredTool = requiredText(contract.requiredTool, "executionContract.requiredTool", 96);
    const requiredPermission = requiredText(contract.requiredPermission, "executionContract.requiredPermission", 96);
    const autonomyClass = requiredText(contract.autonomyClass, "executionContract.autonomyClass", 32);
    if (!AUTONOMY_CLASSES.has(autonomyClass)) {
      throw new Error("executionContract.autonomyClass is unsupported.");
    }
    executionContract = Object.freeze({ requiredTool, requiredPermission, autonomyClass });
  }
  return Object.freeze({
    id,
    capability,
    dependencies: Object.freeze(normalizedDependencies),
    filePaths: Object.freeze(normalizedFilePaths),
    estimatedCostUnits,
    maxAttempts,
    action,
    executionContract
  });
}

function findCycle(tasksById) {
  const visiting = new Set();
  const visited = new Set();
  const path = [];
  function visit(id) {
    if (visiting.has(id)) {
      const start = path.indexOf(id);
      return path.slice(start).concat(id);
    }
    if (visited.has(id)) return null;
    visiting.add(id);
    path.push(id);
    for (const dependency of tasksById.get(id).dependencies) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    path.pop();
    visiting.delete(id);
    visited.add(id);
    return null;
  }
  for (const id of tasksById.keys()) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return null;
}

function topologicalOrder(tasksById) {
  const remaining = new Map(
    [...tasksById].map(([id, task]) => [id, new Set(task.dependencies)])
  );
  const order = [];
  while (remaining.size) {
    const ready = [...remaining]
      .filter(([, dependencies]) => dependencies.size === 0)
      .map(([id]) => id)
      .sort();
    if (!ready.length) throw new Error("Task dependency graph contains a cycle.");
    for (const id of ready) {
      order.push(id);
      remaining.delete(id);
      for (const dependencies of remaining.values()) dependencies.delete(id);
    }
  }
  return order;
}

function chooseAgent(capability, agents, loads, executionContract = null) {
  if (!executionContract) return null;
  const candidates = agents
    .filter(agent => agent.enabled && agent.capabilities.includes(capability))
    .filter(agent => !executionContract || agent.allowedTools.includes(executionContract.requiredTool))
    .filter(agent => !executionContract || agent.permissions.includes(executionContract.requiredPermission))
    .filter(agent => !executionContract || agent.autonomy === executionContract.autonomyClass)
    .sort((a, b) => (loads.get(a.id) ?? 0) - (loads.get(b.id) ?? 0) || a.id.localeCompare(b.id));
  return candidates[0] ?? null;
}

export function createAgentOrchestrationPlan({
  goal,
  tasks,
  budgetUnits,
  deadlineAt,
  now = Date.now()
} = {}) {
  const safeGoal = requiredText(goal, "goal", ORCHESTRATOR_LIMITS.maxGoalLength);
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > ORCHESTRATOR_LIMITS.maxTasks) {
    throw new Error("tasks must contain between 1 and 50 items.");
  }
  const safeBudget = safeInteger(budgetUnits, "budgetUnits", 0, ORCHESTRATOR_LIMITS.maxBudgetUnits);
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("now must be a valid timestamp.");
  const deadline = Date.parse(deadlineAt);
  if (!Number.isFinite(deadline) || deadline <= now || deadline - now > ORCHESTRATOR_LIMITS.maxDurationMs) {
    throw new Error("deadlineAt must be within the next 7 days.");
  }

  const normalized = tasks.map(normalizeTask);
  const tasksById = new Map();
  for (const task of normalized) {
    if (tasksById.has(task.id)) throw new Error("Task IDs must be unique.");
    tasksById.set(task.id, task);
  }
  for (const task of normalized) {
    if (task.dependencies.includes(task.id)) throw new Error("A task cannot depend on itself.");
    for (const dependency of task.dependencies) {
      if (!tasksById.has(dependency)) throw new Error("Task dependency does not exist: " + dependency);
    }
  }
  const cycle = findCycle(tasksById);
  if (cycle) throw new Error("Task dependency cycle detected: " + cycle.join(" -> "));

  const fileOwners = [];
  for (const task of normalized) {
    for (const filePath of task.filePaths) {
      const conflict = fileOwners.find(owner =>
        filePath === owner.filePath ||
        filePath.startsWith(owner.filePath + "/") ||
        owner.filePath.startsWith(filePath + "/")
      );
      if (conflict) {
        throw new Error("Conflicting task file ownership: " + conflict.filePath + " and " + filePath);
      }
      fileOwners.push({ filePath, taskId: task.id });
    }
  }

  const totalEstimatedCostUnits = normalized.reduce((sum, task) => sum + task.estimatedCostUnits, 0);
  if (totalEstimatedCostUnits > safeBudget) {
    throw new Error("Estimated task cost exceeds the orchestration budget.");
  }

  const agents = listAgents({ enabledOnly: true });
  const loads = new Map();
  const planned = new Map();
  const orderedIds = topologicalOrder(tasksById);
  for (const id of orderedIds) {
    const task = tasksById.get(id);
    const restricted = task.action !== null && RESTRICTED_ACTIONS.has(task.action);
    const agent = chooseAgent(task.capability, agents, loads, task.executionContract);
    const dependenciesReady = task.dependencies.every(
      dependency => planned.get(dependency)?.status === "planned"
    );
    const assignment = agent && !restricted && dependenciesReady ? agent.id : null;
    if (assignment) loads.set(assignment, (loads.get(assignment) ?? 0) + 1);
    planned.set(id, {
      taskId: id,
      capability: task.capability,
      dependencies: [...task.dependencies],
      filePaths: [...task.filePaths],
      assignedAgentId: assignment,
      status: restricted ? "owner_approval_required" : dependenciesReady && agent ? "planned" : "blocked",
      reason: restricted
        ? "restricted_action_requires_owner_approval"
        : !dependenciesReady
          ? "dependency_not_ready"
          : agent
            ? "eligible_agent_selected"
            : task.executionContract
              ? "no_enabled_agent_matches_execution_contract"
              : "explicit_execution_contract_required",
      estimatedCostUnits: task.estimatedCostUnits,
      maxAttempts: task.maxAttempts,
      requiresOwnerApproval: restricted,
      executionContract: task.executionContract
    });
  }

  return {
    schemaVersion: ORCHESTRATOR_PLAN_VERSION,
    goal: safeGoal,
    generatedAt: new Date(now).toISOString(),
    deadlineAt: new Date(deadline).toISOString(),
    budgetUnits: safeBudget,
    totalEstimatedCostUnits,
    budget: {
      limitUnits: safeBudget,
      estimatedAllocationUnits: totalEstimatedCostUnits,
      remainingUnits: safeBudget - totalEstimatedCostUnits,
      utilizationBasisPoints: safeBudget === 0
        ? 0
        : Math.round(totalEstimatedCostUnits * 10000 / safeBudget),
      taskAllocations: orderedIds.map(id => ({
        taskId: id,
        estimatedCostUnits: tasksById.get(id).estimatedCostUnits,
        allocationShareBasisPoints: totalEstimatedCostUnits === 0
          ? 0
          : Math.round(tasksById.get(id).estimatedCostUnits * 10000 / totalEstimatedCostUnits)
      })),
      reservationApplied: false
    },
    policy: {
      deterministicPlanning: true,
      automaticExecution: false,
      automaticAssignment: false,
      externalProviderCalls: false,
      ownerApprovalRequiredForRestrictedActions: true,
      budgetAccountingOnly: true
    },
    summary: {
      taskCount: normalized.length,
      assignedCount: [...planned.values()].filter(task => task.status === "planned").length,
      blockedCount: [...planned.values()].filter(task => task.status === "blocked").length,
      ownerApprovalCount: [...planned.values()].filter(task => task.requiresOwnerApproval).length,
      fileOwnershipCount: fileOwners.length
    },
    tasks: orderedIds.map(id => planned.get(id))
  };
}
