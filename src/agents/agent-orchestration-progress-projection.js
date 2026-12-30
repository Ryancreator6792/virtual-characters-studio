const STATUSES = new Set([
  "planned", "running", "blocked", "owner_approval_required",
  "completed", "failed", "cancelled"
]);
const TRANSITIONS = {
  planned: new Set(["running", "blocked", "owner_approval_required", "cancelled"]),
  running: new Set(["blocked", "owner_approval_required", "completed", "failed", "cancelled"]),
  blocked: new Set(["running", "cancelled"]),
  owner_approval_required: new Set(["running", "cancelled"]),
  failed: new Set(["running", "cancelled"]),
  completed: new Set(),
  cancelled: new Set()
};

function invalid(message) {
  throw new Error("Orchestration progress projection: " + message);
}

/**
 * Builds a read-only progress view from the verified immutable plan snapshot
 * and its append-only event stream. Invalid or impossible state histories fail
 * closed rather than producing a misleading progress summary.
 */
export function projectAgentOrchestrationProgress({ planReadback, eventReadback } = {}) {
  if (!planReadback || planReadback.integrity?.verified !== true ||
      planReadback.integrity?.readOnly !== true || !planReadback.plan) {
    invalid("a verified read-only plan snapshot is required.");
  }
  if (!eventReadback || eventReadback.readOnly !== true ||
      !Array.isArray(eventReadback.events) ||
      eventReadback.version !== eventReadback.events.length) {
    invalid("a verified read-only event stream is required.");
  }

  const plan = planReadback.plan;
  if (typeof plan.id !== "string" || !plan.id ||
      typeof plan.goal !== "string" || !STATUSES.has(plan.status) ||
      !Array.isArray(plan.tasks) || plan.tasks.length < 1) {
    invalid("the plan snapshot is invalid.");
  }

  let planStatus = plan.status;
  const tasks = new Map();
  for (const task of plan.tasks) {
    if (!task || typeof task.taskId !== "string" || !task.taskId ||
        tasks.has(task.taskId) || !STATUSES.has(task.status)) {
      invalid("the task snapshot is invalid.");
    }
    tasks.set(task.taskId, { ...task, currentStatus: task.status });
  }

  const progressNotes = [];
  for (let index = 0; index < eventReadback.events.length; index += 1) {
    const event = eventReadback.events[index];
    if (!event || event.planId !== plan.id || event.sequence !== index + 1 ||
        typeof event.eventId !== "string" || typeof event.actor !== "string" ||
        typeof event.reasonCode !== "string") {
      invalid("event identity or sequence is inconsistent.");
    }

    if (event.type === "progress_note") {
      if (event.taskId !== null || event.status !== null ||
          !event.metadata || typeof event.metadata !== "object" ||
          Array.isArray(event.metadata)) {
        invalid("a progress note has an invalid shape.");
      }
      progressNotes.push(event);
      continue;
    }

    if (event.type !== "plan_status_changed" && event.type !== "task_status_changed") {
      invalid("an unsupported event type was encountered.");
    }
    if (!STATUSES.has(event.status)) invalid("a status event has an invalid status.");

    let current;
    let apply;
    if (event.type === "plan_status_changed") {
      if (event.taskId !== null) invalid("a plan event targets a task.");
      current = planStatus;
      apply = next => { planStatus = next; };
    } else {
      if (typeof event.taskId !== "string" || !tasks.has(event.taskId)) {
        invalid("a task event targets an unknown task.");
      }
      const task = tasks.get(event.taskId);
      current = task.currentStatus;
      apply = next => { task.currentStatus = next; };
    }

    if (!TRANSITIONS[current]?.has(event.status)) {
      invalid("illegal status transition from " + current + " to " + event.status + ".");
    }
    apply(event.status);
  }

  const taskList = [...tasks.values()].map(({ currentStatus, ...task }) => ({
    ...task,
    status: currentStatus
  }));
  const counts = { planned: 0, running: 0, blocked: 0,
    owner_approval_required: 0, completed: 0, failed: 0, cancelled: 0 };
  for (const task of taskList) counts[task.status] += 1;

  return {
    planId: plan.id,
    goal: plan.goal,
    status: planStatus,
    taskCount: taskList.length,
    completedTaskCount: counts.completed,
    remainingTaskCount: taskList.length - counts.completed - counts.cancelled,
    taskStatusCounts: counts,
    tasks: taskList,
    progressNotes,
    eventVersion: eventReadback.version,
    integrity: { verified: true, readOnly: true }
  };
}
