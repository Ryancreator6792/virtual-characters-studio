import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDurableRecoveryDecisionAudit
} from "../src/agents/agent-task-recovery-decision-audit.js";

const observedAt = "2026-12-22T00:00:00.000Z";

test("normalizes dry-run decisions into stable, privacy-minimized audit records", () => {
  const result = buildDurableRecoveryDecisionAudit({
    mode: "dry_run",
    observedAt,
    results: [
      { taskId: 1, agentId: "system_observer", decision: "defer", reason: "retry_not_due", secret: "must-not-appear" },
      { taskId: 2, agentId: "system_observer", decision: "requires_recovery_classification", reason: "expired_lease_requires_side_effect_journal_and_retry_policy" }
    ]
  });
  assert.equal(result.recordCount, 2);
  assert.deepEqual(result.records[0], {
    taskId: 1, agentId: "system_observer", stage: "dry_run",
    decision: "defer", reason: "retry_not_due"
  });
  assert.equal(JSON.stringify(result).includes("must-not-appear"), false);
  assert.equal(result.persistenceEnabled, false);
  assert.equal(result.sensitivePayloadsIncluded, false);
});

test("coordinator recovery classification is recorded without nested task or journal data", () => {
  const result = buildDurableRecoveryDecisionAudit({
    mode: "recover",
    observedAt,
    results: [{
      taskId: 7,
      agentId: "system_observer",
      action: "recovery_classified",
      recovery: {
        recovered: true,
        decision: "awaiting_reconciliation",
        sideEffectOutcome: "ambiguous",
        task: { inputData: { private: "payload" }, leaseToken: "secret" }
      }
    }]
  });
  assert.deepEqual(result.records[0], {
    taskId: 7, agentId: "system_observer", stage: "recover",
    decision: "awaiting_reconciliation", reason: "unspecified"
  });
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal(JSON.stringify(result).includes("secret"), false);
});

test("execution attempts are never mislabeled as successful completion", () => {
  const result = buildDurableRecoveryDecisionAudit({
    mode: "recover",
    observedAt,
    results: [{
      taskId: 8, agentId: "system_observer", action: "execution_attempted",
      execution: { completed: true, outputData: { secret: "hidden" } }
    }]
  });
  assert.equal(result.records[0].decision, "execution_attempted");
  assert.equal(JSON.stringify(result).includes("hidden"), false);
});

test("unknown reasons are redacted and invalid or oversized batches fail closed", () => {
  const result = buildDurableRecoveryDecisionAudit({
    mode: "preview", observedAt,
    results: [{ taskId: 1, agentId: "system_observer", decision: "skip", reason: "customer@example.com" }]
  });
  assert.equal(result.records[0].reason, "unspecified");
  assert.throws(() => buildDurableRecoveryDecisionAudit({
    mode: "preview", observedAt,
    results: [{ taskId: 1, agentId: "system_observer" }, { taskId: 1, agentId: "system_observer" }]
  }), /duplicate task IDs/);
  assert.throws(() => buildDurableRecoveryDecisionAudit({
    mode: "preview", observedAt, maxRecords: 1,
    results: [{ taskId: 1, agentId: "system_observer" }, { taskId: 2, agentId: "system_observer" }]
  }), /exceeds maxRecords/);
  assert.throws(() => buildDurableRecoveryDecisionAudit({
    mode: "automatic", observedAt, results: []
  }), /mode must be/);
});

test("invalid timestamps and identities are rejected", () => {
  assert.throws(() => buildDurableRecoveryDecisionAudit({
    mode: "dry_run", observedAt: "bad", results: []
  }), /valid timestamp/);
  assert.throws(() => buildDurableRecoveryDecisionAudit({
    mode: "dry_run", observedAt, results: [{ taskId: 0, agentId: "system_observer" }]
  }), /positive taskId/);
});
