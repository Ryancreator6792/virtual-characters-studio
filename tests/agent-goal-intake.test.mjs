import test from "node:test";
import assert from "node:assert/strict";
import { createAndPersistAgentGoal } from "../src/agents/agent-goal-intake.js";

test("validates the goal graph before attempting durable storage", async () => {
  let databaseTouched = false;
  const db = {
    prepare() {
      databaseTouched = true;
      throw new Error("database should not be touched");
    },
    batch() {
      databaseTouched = true;
      throw new Error("database should not be touched");
    }
  };
  await assert.rejects(createAndPersistAgentGoal({
    db,
    goal: "Prepare a safe engineering change",
    tasks: [
      { id: "diagnose", capability: "error_detection", dependencies: ["review"] },
      { id: "review", capability: "content_review", dependencies: ["diagnose"] }
    ],
    budgetUnits: 10,
    deadlineAt: "2026-12-31T12:00:00.000Z",
    idempotencyKey: "goal:cycle-check",
    now: Date.parse("2026-12-30T12:00:00.000Z")
  }), /cycle/i);
  assert.equal(databaseTouched, false);
});

test("rejects an invalid goal before any durable write", async () => {
  let databaseTouched = false;
  const db = {
    prepare() {
      databaseTouched = true;
      throw new Error("database should not be touched");
    },
    batch() {
      databaseTouched = true;
      throw new Error("database should not be touched");
    }
  };
  await assert.rejects(createAndPersistAgentGoal({
    db,
    goal: " ",
    tasks: [{ id: "diagnose", capability: "error_detection" }],
    budgetUnits: 5,
    deadlineAt: "2026-12-31T12:00:00.000Z",
    idempotencyKey: "goal:invalid-input",
    now: Date.parse("2026-12-30T12:00:00.000Z")
  }), /goal is required/i);
  assert.equal(databaseTouched, false);
});

test("requires the caller to provide an idempotency key", async () => {
  await assert.rejects(createAndPersistAgentGoal({
    db: { prepare() { throw new Error("unexpected database access"); }, batch() {} },
    goal: "Prepare a safe engineering change",
    tasks: [{ id: "diagnose", capability: "error_detection" }],
    budgetUnits: 5,
    deadlineAt: "2026-12-31T12:00:00.000Z",
    now: Date.parse("2026-12-30T12:00:00.000Z")
  }), /idempotencyKey is required/i);
});
