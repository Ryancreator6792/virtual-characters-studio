const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const DELIVERY_STATES = new Set(["pending", "delivering", "delivered", "dead_letter"]);

function observedTimestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}
function validText(value, max = 128) {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

/** Bounded read-only status view of dispatch rows created by owner manual-resume commits. */
export async function getOwnerManualResumeDispatchOverview({ db, limit = DEFAULT_LIMIT, now = Date.now() } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new Error("limit must be between 1 and 50.");
  }
  const observedAt = observedTimestamp(now);
  const source = "agent_task_events + agent_task_outbox + agent_tasks";
  const where = " FROM agent_task_outbox AS outbox " +
    "INNER JOIN agent_task_events AS event ON event.event_id = outbox.event_id AND event.task_id = outbox.task_id " +
    "INNER JOIN agent_tasks AS task ON task.id = outbox.task_id " +
    "WHERE event.event_type = 'owner_manual_resume_committed' AND outbox.event_type = 'agent_task_dispatch'";
  let summaryResult;
  let itemResult;
  try {
    summaryResult = await db.prepare(
      "SELECT outbox.delivery_state, COUNT(*) AS item_count " + where + " GROUP BY outbox.delivery_state"
    ).all();
    itemResult = await db.prepare(
      "SELECT outbox.task_id, outbox.delivery_state, outbox.attempt_count, " +
      "outbox.available_at, outbox.created_at, outbox.delivered_at, " +
      "task.agent_role, task.task_type, task.status, task.recovery_state " +
      where + " ORDER BY outbox.created_at DESC, outbox.task_id ASC LIMIT ?"
    ).bind(limit + 1).all();
  } catch {
    throw new Error("Manual-resume dispatch overview query failed.");
  }
  if (!Array.isArray(summaryResult?.results) || !Array.isArray(itemResult?.results)) {
    throw new Error("Manual-resume dispatch overview returned invalid data.");
  }
  const counts = { pending: 0, delivering: 0, delivered: 0, deadLetter: 0 };
  for (const row of summaryResult.results) {
    if (!DELIVERY_STATES.has(row?.delivery_state) ||
        !Number.isSafeInteger(Number(row.item_count)) || Number(row.item_count) < 0) {
      throw new Error("Manual-resume dispatch summary contains invalid data.");
    }
    const key = row.delivery_state === "dead_letter" ? "deadLetter" : row.delivery_state;
    counts[key] = Number(row.item_count);
  }
  const rows = itemResult.results;
  if (!rows.every(row => Number.isSafeInteger(Number(row?.task_id)) && Number(row.task_id) > 0 &&
      DELIVERY_STATES.has(row.delivery_state) &&
      Number.isSafeInteger(Number(row.attempt_count)) && Number(row.attempt_count) >= 0 &&
      validText(row.available_at, 64) && validText(row.created_at, 64) &&
      (row.delivered_at === null || validText(row.delivered_at, 64)) &&
      validText(row.agent_role) && validText(row.task_type) &&
      validText(row.status, 64) && validText(row.recovery_state, 64))) {
    throw new Error("Manual-resume dispatch rows contain invalid data.");
  }
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit).map(row => ({
    taskId: Number(row.task_id),
    deliveryState: row.delivery_state,
    attemptCount: Number(row.attempt_count),
    availableAt: row.available_at,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    task: { agentRole: row.agent_role, taskType: row.task_type, status: row.status, recoveryState: row.recovery_state }
  }));
  return {
    observedAt, source, limit,
    totalCount: Object.values(counts).reduce((total, count) => total + count, 0),
    counts, returnedItems: items.length, hasMore, items,
    safety: {
      readOnly: true, databaseWrites: false, queuePublication: false,
      taskExecution: false, providerCalls: false, sensitiveIdentifiersOmitted: true
    }
  };
}
