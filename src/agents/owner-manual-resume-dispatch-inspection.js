const MAX_ITEMS = 20;
const STATES = new Set(["pending", "delivering", "delivered", "dead_letter"]);
function timestamp(value) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error("Invalid dispatch timestamp.");
  return parsed.toISOString();
}
function textValue(value, max = 128) {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

/** Read-only, privacy-minimized inspection of one task's manual-resume dispatch history. */
export async function inspectOwnerManualResumeDispatch({ db, taskId, now = Date.now() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error("A positive task ID is required.");
  const observedAt = timestamp(now);
  let result;
  try {
    result = await db.prepare(
      "SELECT outbox.delivery_state, outbox.attempt_count, outbox.available_at, " +
      "outbox.created_at, outbox.delivered_at, task.agent_role, task.task_type, " +
      "task.status, task.recovery_state FROM agent_task_outbox AS outbox " +
      "INNER JOIN agent_task_events AS event ON event.event_id = outbox.event_id AND event.task_id = outbox.task_id " +
      "INNER JOIN agent_tasks AS task ON task.id = outbox.task_id " +
      "WHERE outbox.task_id = ? AND event.event_type = 'owner_manual_resume_committed' " +
      "AND outbox.event_type = 'agent_task_dispatch' " +
      "ORDER BY outbox.created_at DESC LIMIT ?"
    ).bind(taskId, MAX_ITEMS + 1).all();
  } catch {
    throw new Error("Manual-resume dispatch inspection query failed.");
  }
  if (!Array.isArray(result?.results)) throw new Error("Manual-resume dispatch inspection returned invalid data.");
  const rows = result.results;
  if (!rows.every(row => STATES.has(row?.delivery_state) &&
      Number.isSafeInteger(Number(row.attempt_count)) && Number(row.attempt_count) >= 0 &&
      textValue(row.available_at, 64) && textValue(row.created_at, 64) &&
      (row.delivered_at === null || textValue(row.delivered_at, 64)) &&
      textValue(row.agent_role) && textValue(row.task_type) &&
      textValue(row.status, 64) && textValue(row.recovery_state, 64))) {
    throw new Error("Manual-resume dispatch inspection contains invalid data.");
  }
  const items = rows.slice(0, MAX_ITEMS).map(row => ({
    deliveryState: row.delivery_state,
    attemptCount: Number(row.attempt_count),
    availableAt: row.available_at,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    task: { agentRole: row.agent_role, taskType: row.task_type, status: row.status, recoveryState: row.recovery_state }
  }));
  return {
    taskId, observedAt, source: "agent_task_outbox + agent_task_events + agent_tasks",
    returnedItems: items.length, hasMore: rows.length > MAX_ITEMS, items,
    safety: { readOnly: true, databaseWrites: false, queuePublication: false,
      taskExecution: false, providerInvocation: false, sensitiveIdentifiersOmitted: true }
  };
}
