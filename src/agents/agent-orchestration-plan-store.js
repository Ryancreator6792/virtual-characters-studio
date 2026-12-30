function requiredText(value, field, maxLength = 256) {
  if (typeof value !== "string" || !value.trim()) throw new Error(field + " is required.");
  const normalized = value.trim();
  if (normalized.length > maxLength) throw new Error(field + " exceeds the maximum length.");
  return normalized;
}
function serializePlan(plan) {
  if (!plan || typeof plan !== "object" || Array.isArray(plan) ||
      typeof plan.schemaVersion !== "string" || typeof plan.goal !== "string" ||
      !Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > 50 ||
      !plan.policy || plan.policy.automaticExecution !== false ||
      plan.policy.automaticAssignment !== false) {
    throw new Error("Orchestration plan contract is invalid or enables automatic execution.");
  }
  let serialized;
  try { serialized = JSON.stringify(plan); } catch {
    throw new Error("Orchestration plan must be JSON serializable.");
  }
  if (typeof serialized !== "string" || serialized.length > 200000) {
    throw new Error("Orchestration plan exceeds the supported size.");
  }
  return serialized;
}
function normalizeTask(row) {
  let dependencies;
  try { dependencies = JSON.parse(row.dependencies_json); } catch {
    throw new Error("Stored orchestration task dependencies are invalid.");
  }
  if (!Array.isArray(dependencies)) throw new Error("Stored orchestration task dependencies are invalid.");
  return {
    taskId: row.task_key, ordinal: row.ordinal, capability: row.capability,
    dependencies, assignedAgentId: row.assigned_agent_id, status: row.status,
    reason: row.reason, estimatedCostUnits: row.estimated_cost_units,
    maxAttempts: row.max_attempts, requiresOwnerApproval: row.requires_owner_approval === 1
  };
}
export async function persistAgentOrchestrationPlan({
  db, plan, idempotencyKey, createdBy = "system_orchestrator",
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
  const key = requiredText(idempotencyKey, "idempotencyKey");
  const creator = requiredText(createdBy, "createdBy", 128);
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    throw new Error("A secure UUID provider is required.");
  }
  const serializedPlan = serializePlan(plan);
  const planId = cryptoProvider.randomUUID();
  if (typeof planId !== "string" || !/^[0-9a-f-]{36}$/i.test(planId)) {
    throw new Error("Secure plan identity generation failed.");
  }
  const statements = [db.prepare(`
    INSERT INTO agent_orchestration_plans (
      id, idempotency_key, schema_version, goal, budget_units,
      total_estimated_cost_units, deadline_at, created_by, plan_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(idempotency_key) DO NOTHING
  `).bind(planId, key, plan.schemaVersion, plan.goal, plan.budgetUnits,
    plan.totalEstimatedCostUnits, plan.deadlineAt, creator, serializedPlan)];
  for (let index = 0; index < plan.tasks.length; index += 1) {
    const task = plan.tasks[index];
    if (!task || typeof task.taskId !== "string" || !Array.isArray(task.dependencies) ||
        !["planned", "blocked", "owner_approval_required"].includes(task.status) ||
        !Number.isSafeInteger(task.estimatedCostUnits) ||
        !Number.isSafeInteger(task.maxAttempts)) {
      throw new Error("Orchestration task snapshot is invalid.");
    }
    const taskId = cryptoProvider.randomUUID();
    if (typeof taskId !== "string" || !/^[0-9a-f-]{36}$/i.test(taskId)) {
      throw new Error("Secure orchestration task identity generation failed.");
    }
    statements.push(db.prepare(`
      INSERT INTO agent_orchestration_tasks (
        id, plan_id, task_key, ordinal, capability, dependencies_json,
        assigned_agent_id, status, reason, estimated_cost_units,
        max_attempts, requires_owner_approval
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM agent_orchestration_plans WHERE id = ? AND plan_json = ?)
        AND NOT EXISTS (SELECT 1 FROM agent_orchestration_tasks WHERE plan_id = ?)
    `).bind(taskId, planId, task.taskId, index, task.capability,
      JSON.stringify(task.dependencies), task.assignedAgentId ?? null, task.status,
      task.reason, task.estimatedCostUnits, task.maxAttempts,
      task.requiresOwnerApproval === true ? 1 : 0, planId, serializedPlan, planId));
  }
  await db.batch(statements);
  const stored = await db.prepare(`
    SELECT id, idempotency_key, schema_version, goal, status, budget_units,
      total_estimated_cost_units, deadline_at, created_by, plan_json, created_at
    FROM agent_orchestration_plans WHERE idempotency_key = ? LIMIT 1
  `).bind(key).first();
  if (!stored) throw new Error("Orchestration plan persistence could not be verified.");
  if (stored.plan_json !== serializedPlan) {
    throw new Error("Idempotency key conflict: orchestration plan does not match.");
  }
  const taskResult = await db.prepare(`
    SELECT task_key, ordinal, capability, dependencies_json, assigned_agent_id,
      status, reason, estimated_cost_units, max_attempts, requires_owner_approval
    FROM agent_orchestration_tasks WHERE plan_id = ? ORDER BY ordinal ASC
  `).bind(stored.id).all();
  if (!taskResult || !Array.isArray(taskResult.results) ||
      taskResult.results.length !== plan.tasks.length) {
    throw new Error("Persisted orchestration task graph is incomplete.");
  }
  return {
    created: stored.id === planId, reused: stored.id !== planId,
    plan: {
      id: stored.id, idempotencyKey: stored.idempotency_key,
      schemaVersion: stored.schema_version, goal: stored.goal, status: stored.status,
      budgetUnits: stored.budget_units, totalEstimatedCostUnits: stored.total_estimated_cost_units,
      deadlineAt: stored.deadline_at, createdBy: stored.created_by, createdAt: stored.created_at,
      tasks: taskResult.results.map(normalizeTask)
    }
  };
}
