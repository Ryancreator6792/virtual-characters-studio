import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import {
  planAtomicAgentTaskFanOut
} from "../src/agents/agent-task-fanout-planner.js";

const parentTask = {
  id: 42,
  agentId: "scriptwriter",
  projectId: 7,
  characterId: 9,
  contentId: null
};

async function plan(children, overrides = {}) {
  return planAtomicAgentTaskFanOut({
    parentTask,
    creatorAgentId: "production_manager",
    leaseToken: "lease-token-for-parent-0000001",
    leaseGeneration: 3,
    stageKey: "screenplay-fanout",
    stageVersion: "1",
    children,
    cryptoProvider: webcrypto,
    ...overrides
  });
}

const child = {
  agentId: "production_manager",
  taskType: "episode_shot_plan_create",
  inputData: { sourceScreenplayTaskId: 42 },
  priority: 4
};

test("builds deterministic child, event and outbox identities", async () => {
  const first = await plan([child]);
  const second = await plan([child]);
  assert.equal(first.children[0].idempotencyKey, second.children[0].idempotencyKey);
  assert.equal(first.children[0].requestFingerprint, second.children[0].requestFingerprint);
  assert.equal(first.children[0].eventId, second.children[0].eventId);
  assert.equal(first.children[0].outboxDedupeKey, second.children[0].outboxDedupeKey);
  assert.ok(first.children[0].outboxDedupeKey.length <= 256);
  assert.equal(first.children[0].projectId, 7);
  assert.equal(first.children[0].characterId, 9);
  assert.equal(first.parent.agentId, "scriptwriter");
  assert.equal(first.creatorAgentId, "production_manager");
});

test("fingerprint changes when immutable child input changes", async () => {
  const first = await plan([child]);
  const second = await plan([{ ...child, inputData: { sourceScreenplayTaskId: 43 } }]);
  assert.notEqual(first.children[0].requestFingerprint, second.children[0].requestFingerprint);
  assert.equal(first.children[0].idempotencyKey, second.children[0].idempotencyKey);
});

test("rejects duplicate child identity in one fan-out", async () => {
  await assert.rejects(() => plan([child, child]), /duplicate child identities/);
});

test("rejects missing or malformed parent lease", async () => {
  await assert.rejects(() => plan([child], { leaseToken: "short" }), /at least 16 characters/);
  await assert.rejects(() => plan([child], { leaseGeneration: 0 }), /positive integer/);
});

test("rejects an orchestrator without task creation permission", async () => {
  await assert.rejects(() => plan([child], {
    creatorAgentId: "system_observer"
  }), /orchestrator is not authorized to create child tasks/);
});

test("rejects invalid child descriptors and excessive fan-out", async () => {
  await assert.rejects(() => plan([{ ...child, priority: 11 }]), /priority must be an integer/);
  await assert.rejects(() => plan(Array.from({ length: 11 }, (_, i) => ({
    ...child, taskType: `task_${i}`
  }))), /between 1 and 10/);
});


test("child identity stays stable across lease renewal and stage-version checkpoint updates", async () => {
  const first = await plan([child], {
    leaseToken: "lease-token-for-parent-0000001",
    leaseGeneration: 3,
    stageVersion: "1"
  });
  const resumed = await plan([child], {
    leaseToken: "lease-token-for-parent-0000002",
    leaseGeneration: 4,
    stageVersion: "2"
  });

  assert.equal(resumed.children[0].idempotencyKey, first.children[0].idempotencyKey);
  assert.equal(resumed.children[0].requestFingerprint, first.children[0].requestFingerprint);
  assert.equal(resumed.children[0].eventId, first.children[0].eventId);
  assert.equal(resumed.children[0].outboxDedupeKey, first.children[0].outboxDedupeKey);
});

test("child identity changes when parent, stage, child role, task type or contract changes", async () => {
  const baseline = await plan([child]);
  const baselineKey = baseline.children[0].idempotencyKey;
  const variants = [
    await plan([child], { parentTask: { ...parentTask, id: 43 } }),
    await plan([child], { stageKey: "localization-fanout" }),
    await plan([{ ...child, agentId: "visual_director" }]),
    await plan([{ ...child, taskType: "episode_visual_review" }]),
    await plan([child], { contractVersion: "2" })
  ];

  for (const variant of variants) {
    assert.notEqual(variant.children[0].idempotencyKey, baselineKey);
  }
});

console.log("Durable Task Fan-out Planner tests passed.");
