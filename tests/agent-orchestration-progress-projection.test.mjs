import test from "node:test";
import assert from "node:assert/strict";
import { projectAgentOrchestrationProgress } from "../src/agents/agent-orchestration-progress-projection.js";

function fixtures(events = []) {
  return {
    planReadback: {
      integrity: { verified: true, readOnly: true },
      plan: {
        id: "plan-001", goal: "Build the VCS agent workforce",
        status: "planned",
        tasks: [
          { taskId: "design", status: "planned", capability: "planning" },
          { taskId: "review", status: "owner_approval_required", capability: "review" }
        ]
      }
    },
    eventReadback: { events, version: events.length, readOnly: true }
  };
}
function event(sequence, type, status, taskId = null) {
  return {
    eventId: "event-" + sequence, planId: "plan-001", sequence,
    type, status, taskId, actor: "system_orchestrator",
    reasonCode: "test_event", metadata: {}
  };
}

test("projects plan and task statuses from the immutable snapshot and event stream", () => {
  const input = fixtures([
    event(1, "plan_status_changed", "running"),
    event(2, "task_status_changed", "running", "design"),
    event(3, "task_status_changed", "completed", "design")
  ]);
  const result = projectAgentOrchestrationProgress(input);
  assert.equal(result.status, "running");
  assert.equal(result.tasks[0].status, "completed");
  assert.equal(result.tasks[1].status, "owner_approval_required");
  assert.equal(result.completedTaskCount, 1);
  assert.equal(result.remainingTaskCount, 1);
  assert.equal(result.integrity.readOnly, true);
});

test("includes progress notes without changing lifecycle status", () => {
  const note = { ...event(1, "progress_note", null), reasonCode: "analysis_saved" };
  const result = projectAgentOrchestrationProgress(fixtures([note]));
  assert.equal(result.status, "planned");
  assert.equal(result.progressNotes.length, 1);
});

test("rejects an illegal transition from a terminal state", () => {
  const input = fixtures([
    event(1, "plan_status_changed", "completed"),
    event(2, "plan_status_changed", "running")
  ]);
  assert.throws(() => projectAgentOrchestrationProgress(input), /illegal status transition/);
});

test("rejects unknown task targets and sequence gaps", () => {
  assert.throws(() => projectAgentOrchestrationProgress(fixtures([
    event(1, "task_status_changed", "running", "missing")
  ])), /unknown task/);
  const gap = fixtures([event(2, "plan_status_changed", "running")]);
  assert.throws(() => projectAgentOrchestrationProgress(gap), /identity or sequence/);
});

test("fails closed when source integrity flags are absent", () => {
  const input = fixtures();
  input.planReadback.integrity.verified = false;
  assert.throws(() => projectAgentOrchestrationProgress(input), /verified read-only plan snapshot/);
});
