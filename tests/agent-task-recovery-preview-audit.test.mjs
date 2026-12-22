import test from "node:test";
import assert from "node:assert/strict";

import {
  runDurableRecoveryPreviewWithAudit
} from "../src/agents/agent-task-recovery-preview-audit.js";

const db = { prepare() { return {}; } };
const observedAt = "2026-12-22T00:00:00.000Z";
const scan = {
  observedAt,
  limit: 10,
  count: 1,
  candidates: [{ taskId: 17, agentId: "system_observer" }]
};
const validation = {
  mode: "dry_run",
  observedAt,
  candidateCount: 1,
  results: [{
    taskId: 17,
    agentId: "system_observer",
    decision: "defer",
    reason: "retry_not_due"
  }],
  databaseMutations: false,
  coordinatorInvoked: false,
  executorInvoked: false,
  automaticTriggerEnabled: false
};
const audit = {
  mode: "dry_run",
  observedAt,
  recordCount: 1,
  records: [{
    taskId: 17,
    agentId: "system_observer",
    stage: "dry_run",
    decision: "defer",
    reason: "retry_not_due"
  }],
  persistenceEnabled: false,
  sensitivePayloadsIncluded: false
};

function dependencies(calls) {
  return {
    scanCandidates: async args => { calls.scan = args; return scan; },
    validateCandidates: async args => { calls.validate = args; return validation; },
    formatAudit: args => { calls.format = args; return audit; },
    persist: async args => { calls.persist = args; return { persisted: 1, eventIds: ["a".repeat(32)] }; }
  };
}

test("default preview composes scanner, dry-run validator and audit formatter without writes", async () => {
  const calls = {};
  const result = await runDurableRecoveryPreviewWithAudit({
    db, now: observedAt, ...dependencies(calls)
  });
  assert.equal(result.mode, "dry_run");
  assert.equal(result.candidateCount, 1);
  assert.equal(result.databaseMutations, false);
  assert.equal(result.coordinatorInvoked, false);
  assert.equal(result.executorInvoked, false);
  assert.equal(result.automaticTriggerEnabled, false);
  assert.equal(result.persistence.enabled, false);
  assert.equal(calls.persist, undefined);
  assert.deepEqual(calls.validate.candidates, [{ taskId: 17, agentId: "system_observer" }]);
  assert.equal(calls.format.mode, "dry_run");
});

test("append-only audit persistence requires explicit opt-in", async () => {
  const calls = {};
  const result = await runDurableRecoveryPreviewWithAudit({
    db, now: observedAt, persistAudit: true, ...dependencies(calls)
  });
  assert.equal(result.persistence.enabled, true);
  assert.equal(result.persistence.persisted, 1);
  assert.equal(result.databaseMutations, true);
  assert.equal(calls.persist.audit, audit);
});

test("rejects invalid limits, oversized scans and validators that violate read-only guarantees", async () => {
  await assert.rejects(runDurableRecoveryPreviewWithAudit({ db, limit: 26 }), /between 1 and 25/);
  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db, limit: 1, scanCandidates: async () => ({ ...scan, candidates: [scan.candidates[0], scan.candidates[0]] })
  }), /invalid or oversized/);
  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db,
    scanCandidates: async () => scan,
    validateCandidates: async () => ({ ...validation, executorInvoked: true })
  }), /read-only contract/);
});

test("does not persist if audit formatting violates privacy envelope", async () => {
  let persisted = false;
  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db,
    scanCandidates: async () => scan,
    validateCandidates: async () => validation,
    formatAudit: () => ({ ...audit, sensitivePayloadsIncluded: true }),
    persist: async () => { persisted = true; }
  }), /invalid envelope/);
  assert.equal(persisted, false);
});


test("rejects scan metadata and identity drift before validation or persistence", async () => {
  let validated = false;
  let persisted = false;
  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db,
    scanCandidates: async () => ({ ...scan, count: 2 }),
    validateCandidates: async () => { validated = true; return validation; },
    persistAudit: true,
    persist: async () => { persisted = true; }
  }), /metadata mismatch/);
  assert.equal(validated, false);
  assert.equal(persisted, false);

  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db,
    scanCandidates: async () => scan,
    validateCandidates: async () => ({
      ...validation,
      results: [{ ...validation.results[0], taskId: 18 }]
    }),
    persistAudit: true,
    persist: async () => { persisted = true; }
  }), /do not match the scanned candidate identities/);
  assert.equal(persisted, false);
});

test("rejects audit identity drift and invalid persistence receipts", async () => {
  let persisted = false;
  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db,
    scanCandidates: async () => scan,
    validateCandidates: async () => validation,
    formatAudit: () => ({
      ...audit,
      records: [{ ...audit.records[0], agentId: "marketing_manager" }]
    }),
    persistAudit: true,
    persist: async () => { persisted = true; }
  }), /do not match validated candidate identities/);
  assert.equal(persisted, false);

  await assert.rejects(runDurableRecoveryPreviewWithAudit({
    db,
    scanCandidates: async () => scan,
    validateCandidates: async () => validation,
    formatAudit: () => audit,
    persistAudit: true,
    persist: async () => ({ persisted: 0, eventIds: [] })
  }), /invalid receipt/);
});
