const QUEUE_SQL = [
  "SELECT task.id AS task_id, task.agent_role, task.status AS task_status,",
  "task.recovery_state, effect.id AS effect_id, effect.operation_type,",
  "effect.state AS effect_state, effect.error_class,",
  "effect.created_at AS effect_created_at, effect.updated_at AS effect_updated_at",
  "FROM agent_tasks AS task",
  "JOIN agent_task_effects AS effect ON effect.task_id = task.id",
  "WHERE task.status = 'failed'",
  "AND task.recovery_state = 'awaiting_reconciliation'",
  "AND effect.state = 'unknown'",
  "ORDER BY effect.updated_at ASC, task.id ASC, effect.id ASC",
  "LIMIT ?"
].join(" ");

function validTimestamp(value) {
  if (typeof value !== "string" ||
      !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$/.test(value)) {
    return false;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    return false;
  }
  const canonical = new Date(parsed).toISOString();
  return value === canonical || value === canonical.replace(".000Z", "Z");
}

function validRow(row) {
  return Boolean(row &&
    Number.isSafeInteger(row.task_id) && row.task_id > 0 &&
    Number.isSafeInteger(row.effect_id) && row.effect_id > 0 &&
    typeof row.agent_role === "string" && row.agent_role.length > 0 &&
    row.agent_role.length <= 128 && row.agent_role.trim() === row.agent_role &&
    row.task_status === "failed" &&
    row.recovery_state === "awaiting_reconciliation" &&
    row.effect_state === "unknown" &&
    typeof row.operation_type === "string" && row.operation_type.length > 0 &&
    row.operation_type.length <= 80 && row.operation_type.trim() === row.operation_type &&
    (row.error_class === null || (
      typeof row.error_class === "string" &&
      row.error_class.length <= 80 &&
      row.error_class.trim() === row.error_class
    )) &&
    validTimestamp(row.effect_created_at) &&
    validTimestamp(row.effect_updated_at));
}

/**
 * Read-only, bounded view of effects quarantined for owner reconciliation.
 * Never returns operation keys, provider identifiers, fingerprints, evidence,
 * approval IDs, or lease credentials.
 */
export async function getOwnerReconciliationQueue({ db, limit = 20, now = new Date() } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A read-only database is required.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("limit must be an integer from 1 to 50.");
  }

  const observedAt = now instanceof Date && Number.isFinite(now.getTime())
    ? now.toISOString()
    : now;
  if (!validTimestamp(observedAt)) {
    throw new Error("now must be a valid canonical UTC timestamp.");
  }

  const result = await db.prepare(QUEUE_SQL).bind(limit + 1).all();
  const rows = result?.results;
  if (!Array.isArray(rows) || !rows.every(validRow)) {
    throw new Error("Reconciliation queue contains invalid data.");
  }

  const hasMore = rows.length > limit;
  return Object.freeze({
    observedAt,
    source: ["agent_tasks", "agent_task_effects"],
    readOnly: true,
    totalReturned: Math.min(rows.length, limit),
    hasMore,
    items: rows.slice(0, limit).map(row => Object.freeze({
      taskId: row.task_id,
      agentRole: row.agent_role,
      taskStatus: row.task_status,
      recoveryState: row.recovery_state,
      effectId: row.effect_id,
      operationType: row.operation_type,
      effectState: row.effect_state,
      errorClass: row.error_class,
      createdAt: row.effect_created_at,
      updatedAt: row.effect_updated_at
    }))
  });
}
