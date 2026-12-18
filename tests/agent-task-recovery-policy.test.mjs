import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import {
  canonicalizeTaskRequest,
  createTaskRequestFingerprint,
  buildChildTaskIdempotencyKey,
  isCurrentTaskLease,
  calculateRetryDelayMs,
  classifyTaskFailure
} from "../src/agents/agent-task-recovery-policy.js";

const baseRequest = {
  agentId: "scriptwriter",
  taskType: "episode_outline_draft",
  projectId: 7,
  characterId: 3,
  contentId: null,
  inputData: {
    topic: "A durable story",
    options: {
      language: "English",
      tone: "adventure"
    }
  }
};

test("canonical task requests ignore object insertion order", () => {
  const reordered = {
    ...baseRequest,
    inputData: {
      options: {
        tone: "adventure",
        language: "English"
      },
      topic: "A durable story"
    }
  };

  assert.equal(
    canonicalizeTaskRequest(baseRequest),
    canonicalizeTaskRequest(reordered)
  );
});

test("request fingerprints are stable SHA-256 values", async () => {
  const first = await createTaskRequestFingerprint(baseRequest, webcrypto);
  const second = await createTaskRequestFingerprint({
    ...baseRequest,
    inputData: {
      options: {
        tone: "adventure",
        language: "English"
      },
      topic: "A durable story"
    }
  }, webcrypto);

  assert.equal(first, second);
  assert.match(first, /^[a-f0-9]{64}$/);
});

test("different immutable task inputs produce different fingerprints", async () => {
  const first = await createTaskRequestFingerprint(baseRequest, webcrypto);
  const second = await createTaskRequestFingerprint({
    ...baseRequest,
    inputData: {
      ...baseRequest.inputData,
      topic: "A different story"
    }
  }, webcrypto);

  assert.notEqual(first, second);
});

test("canonicalization rejects non-JSON values and invalid identifiers", () => {
  assert.throws(
    () => canonicalizeTaskRequest({
      ...baseRequest,
      inputData: { amount: Number.NaN }
    }),
    /finite numbers/
  );

  assert.throws(
    () => canonicalizeTaskRequest({
      ...baseRequest,
      inputData: { missing: undefined }
    }),
    /non-JSON value/
  );

  assert.throws(
    () => canonicalizeTaskRequest({
      ...baseRequest,
      projectId: 0
    }),
    /positive integer/
  );
});

test("canonicalization preserves prototype-like keys and rejects sparse arrays", () => {
  const inputWithPrototypeKey = JSON.parse('{"__proto__":{"safe":true}}');

  const canonical = canonicalizeTaskRequest({
    ...baseRequest,
    inputData: inputWithPrototypeKey
  });

  assert.match(canonical, /"__proto__"/);

  const sparse = [];
  sparse.length = 1;

  assert.throws(
    () => canonicalizeTaskRequest({
      ...baseRequest,
      inputData: { values: sparse }
    }),
    /sparse array entries/
  );
});

test("child task identity is stable and includes stage and contract version", () => {
  const input = {
    parentTaskId: 42,
    stageKey: "screenplay_to_subtitles",
    childAgentRole: "localization_manager",
    childTaskType: "episode_subtitles_create",
    contractVersion: "2"
  };

  const first = buildChildTaskIdempotencyKey(input);
  const second = buildChildTaskIdempotencyKey({ ...input });

  assert.equal(first, second);
  assert.notEqual(
    first,
    buildChildTaskIdempotencyKey({ ...input, contractVersion: "3" })
  );
  assert.notEqual(
    first,
    buildChildTaskIdempotencyKey({ ...input, parentTaskId: 43 })
  );
});

test("child task identity rejects invalid or oversized components", () => {
  assert.throws(
    () => buildChildTaskIdempotencyKey({
      parentTaskId: 0,
      stageKey: "stage",
      childAgentRole: "scriptwriter",
      childTaskType: "write_script"
    }),
    /positive integer/
  );

  assert.throws(
    () => buildChildTaskIdempotencyKey({
      parentTaskId: 1,
      stageKey: "x".repeat(128),
      childAgentRole: "y".repeat(128),
      childTaskType: "z".repeat(128),
      contractVersion: "1"
    }),
    /exceeds 256/
  );
});

test("only the current unexpired lease token and generation are accepted", () => {
  const lease = {
    storedLeaseToken: "opaque-lease-token-123456",
    storedLeaseGeneration: 4,
    storedLeaseExpiresAt: "2026-12-19T12:05:00.000Z",
    presentedLeaseToken: "opaque-lease-token-123456",
    presentedLeaseGeneration: 4,
    now: Date.parse("2026-12-19T12:04:00.000Z")
  };

  assert.equal(isCurrentTaskLease(lease), true);
  assert.equal(isCurrentTaskLease({
    ...lease,
    presentedLeaseGeneration: 3
  }), false);
  assert.equal(isCurrentTaskLease({
    ...lease,
    presentedLeaseToken: "old-worker-token-123456"
  }), false);
  assert.equal(isCurrentTaskLease({
    ...lease,
    now: Date.parse("2026-12-19T12:05:00.000Z")
  }), false);
});

test("retry delay uses bounded exponential full jitter", () => {
  assert.equal(calculateRetryDelayMs({
    attempt: 1,
    baseDelayMs: 1000,
    maxDelayMs: 5000,
    random: () => 0.5
  }), 500);

  assert.equal(calculateRetryDelayMs({
    attempt: 4,
    baseDelayMs: 1000,
    maxDelayMs: 5000,
    random: () => 0.9
  }), 4500);

  assert.equal(calculateRetryDelayMs({
    attempt: 8,
    baseDelayMs: 1000,
    maxDelayMs: 5000,
    random: () => 0.99
  }), 4950);
});

test("retry delay rejects invalid attempt and random bounds", () => {
  assert.throws(
    () => calculateRetryDelayMs({ attempt: 0 }),
    /1 to 30/
  );
  assert.throws(
    () => calculateRetryDelayMs({ attempt: 1, random: () => 1 }),
    /0 inclusive to 1 exclusive/
  );
});

test("ambiguous external side effects require reconciliation, never blind retry", () => {
  assert.deepEqual(
    classifyTaskFailure({
      kind: "transient",
      sideEffectOutcome: "unknown"
    }),
    {
      recoveryState: "awaiting_reconciliation",
      retryAllowed: false,
      reconciliationRequired: true
    }
  );
});

test("known safe transient failures may enter retry wait", () => {
  assert.deepEqual(
    classifyTaskFailure({
      kind: "transient",
      sideEffectOutcome: "not_applied"
    }),
    {
      recoveryState: "retry_wait",
      retryAllowed: true,
      reconciliationRequired: false
    }
  );
});

test("permanent and policy-blocked failures cannot be automatically retried", () => {
  assert.equal(
    classifyTaskFailure({ kind: "permanent" }).retryAllowed,
    false
  );
  assert.equal(
    classifyTaskFailure({ kind: "policy_blocked" }).retryAllowed,
    false
  );
  assert.equal(
    classifyTaskFailure({ kind: "budget_blocked" }).retryAllowed,
    false
  );
});

console.log("Durable Task Recovery Policy tests passed.");
console.log("Fingerprint, child identity, lease fencing, retry and reconciliation policies verified.");
