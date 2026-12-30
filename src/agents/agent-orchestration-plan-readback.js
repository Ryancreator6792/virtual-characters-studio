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

const AUTONOMY_CLASSES = new Set(["read_only", "draft_only", "bounded_execution", "review_only", "approval_gated"]);

function parsePlanJson(value) {
  let plan;
  try {
    plan = JSON.parse(value);
  } catch {
    throw new Error("Stored orchestration plan JSON is invalid.");
  }
  if (!plan || typeof plan !== "object" || Array.isArray(plan) ||
      typeof plan.schemaVersion !== "string" || typeof plan.goal !== "string" ||
      !Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > 50 ||
      !plan.policy || plan.policy.automaticExecution !== false ||
      plan.policy.automaticAssignment !== false) {
    throw new Error("Stored orchestration plan contract is invalid.");
  }
  for (const task of plan.tasks) {
    if (!task || (task.executionContract !== undefined && task.executionContract !== null &&
        (!task.executionContract || typeof task.executionContract !== "object" ||
         Array.isArray(task.executionContract) ||
         typeof task.executionContract.requiredTool !== "string" || !task.executionContract.requiredTool.trim() ||
         typeof task.executionContract.requiredPermission !== "string" || !task.executionContract.requiredPermission.trim() ||
         !AUTONOMY_CLASSES.has(task.executionContract.autonomyClass)))) {
      throw new Error("Stored orchestration task execution contract is invalid.");
    }
  }
  return plan;
}

function parseDependencies(value) {
  let dependencies;
  try {
    dependencies = JSON.parse(value);
  } catch {
    throw new Error("Stored orchestration task dependencies are invalid.");
  }
  if (!Array.isArray(dependencies) ||
      dependencies.some(item => typeof item !== "string" || !item.trim()) ||
      new Set(dependencies).size !== dependencies.length) {
    throw new Error("Stored orchestration task dependencies are invalid.");
  }
  return dependencies;
}

function normalizeStoredTask(row, index) {
  if (!row || !Number.isSafeInteger(row.ordinal) || row.ordinal !== index ||
      typeof row.task_key !== "string" || !row.task_key ||
      typeof row.capability !== "string" || !row.capability ||
      !["planned", "blocked", "owner_approval_required"].includes(row.status) ||
      !Number.isSafeInteger(row.estimated_cost_units) || row.estimated_cost_units < 0 ||
      !Number.isSafeInteger(row.max_attempts) || row.max_attempts < 1 || row.max_attempts > 5 ||
      ![0, 1].includes(row.requires_owner_approval)) {
    throw new Error("Stored orchestration task snapshot is invalid.");
  }
  return {
    taskId: row.task_key,
    ordinal: row.ordinal,
    capability: row.capability,
    dependencies: parseDependencies(row.dependencies_json),
    assignedAgentId: row.assigned_agent_id,
    status: row.status,
    reason: row.reason,
    estimatedCostUnits: row.estimated_cost_units,
    maxAttempts: row.max_attempts,
    requiresOwnerApproval: row.requires_owner_approval === 1
  };
}

function assertTaskSnapshotMatches(plan, tasks) {
  if (plan.tasks.length !== tasks.length) {
    throw new Error("Persisted orchestration task graph is incomplete.");
  }
  const seen = new Set();
  for (let index = 0; index < tasks.length; index += 1) {
    const expected = plan.tasks[index];
    const actual = tasks[index];
    if (!expected || expected.taskId !== actual.taskId || seen.has(actual.taskId) ||
        expected.capability !== actual.capability ||
        JSON.stringify(expected.dependencies) !== JSON.stringify(actual.dependencies) ||
        (expected.assignedAgentId ?? null) !== (actual.assignedAgentId ?? null) ||
        expected.status !== actual.status || expected.reason !== actual.reason ||
        expected.estimatedCostUnits !== actual.estimatedCostUnits ||
        expected.maxAttempts !== actual.maxAttempts ||
        Boolean(expected.requiresOwnerApproval) !== actual.requiresOwnerApproval) {
      throw new Error("Persisted orchestration task graph does not match its plan snapshot.");
    }
    seen.add(actual.taskId);
  }
}

/**
 * Reads a persisted orchestration plan and verifies its task graph against
 * the immutable plan JSON snapshot. This function performs SELECT queries only.
 */
export async function getAgentOrchestrationPlan({
  db,
  planId,
  idempotencyKey
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const hasPlanId = typeof planId === "string" && planId.trim().length > 0;
  const hasKey = typeof idempotencyKey === "string" && idempotencyKey.trim().length > 0;
  if (hasPlanId === hasKey) {
    throw new Error("Provide exactly one of planId or idempotencyKey.");
  }

  let query;
  let value;
  if (hasPlanId) {
    value = requiredText(planId, "planId");
    query = "SELECT id, idempotency_key, schema_version, goal, status, budget_units, total_estimated_cost_units, deadline_at, created_by, plan_json, created_at FROM agent_orchestration_plans WHERE id = ? LIMIT 1";
  } else {
    value = requiredText(idempotencyKey, "idempotencyKey");
    query = "SELECT id, idempotency_key, schema_version, goal, status, budget_units, total_estimated_cost_units, deadline_at, created_by, plan_json, created_at FROM agent_orchestration_plans WHERE idempotency_key = ? LIMIT 1";
  }
  const stored = await db.prepare(query).bind(value).first();
  if (!stored) return null;

  const plan = parsePlanJson(stored.plan_json);
  if (plan.schemaVersion !== stored.schema_version || plan.goal !== stored.goal ||
      plan.budgetUnits !== stored.budget_units ||
      plan.totalEstimatedCostUnits !== stored.total_estimated_cost_units ||
      plan.deadlineAt !== stored.deadline_at) {
    throw new Error("Stored orchestration plan metadata does not match its JSON snapshot.");
  }

  const result = await db.prepare(`
    SELECT task_key, ordinal, capability, dependencies_json, assigned_agent_id,
      status, reason, estimated_cost_units, max_attempts, requires_owner_approval
    FROM agent_orchestration_tasks WHERE plan_id = ? ORDER BY ordinal ASC
  `).bind(stored.id).all();
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Persisted orchestration task graph could not be read.");
  }
  const tasks = result.results.map(normalizeStoredTask);
  assertTaskSnapshotMatches(plan, tasks);

  return {
    plan: {
      id: stored.id,
      idempotencyKey: stored.idempotency_key,
      schemaVersion: stored.schema_version,
      goal: stored.goal,
      status: stored.status,
      budgetUnits: stored.budget_units,
      totalEstimatedCostUnits: stored.total_estimated_cost_units,
      deadlineAt: stored.deadline_at,
      createdBy: stored.created_by,
      createdAt: stored.created_at,
      tasks: tasks.map((task, index) => ({
        ...task,
        executionContract: plan.tasks[index].executionContract ?? null
      }))
    },
    integrity: {
      verified: true,
      taskCount: tasks.length,
      readOnly: true
    }
  };
}
