import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  prepareAgentTaskEffect,
  transitionAgentTaskEffect
} from "../src/agents/agent-task-effect-journal-store.js";
import {
  recoverExpiredAgentTaskLeaseWithAtomicAudit
} from "../src/agents/agent-task-recovery-atomic-integration.js";
import { verifyAgentTaskRecoveryEvidence } from "../src/agents/agent-task-recovery-evidence-integrity.js";

const root = new URL("../migrations/agent-queue-durable-recovery-audit-proof-nonprod/", import.meta.url);
const now = "2026-12-22T01:00:00.000Z";
const dispatchAt = "2026-12-22T00:20:00.000Z";
const leaseToken = "restart-reconcile-worker-000001";
const eventIdFactory = () => "c".repeat(32);

function createFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-recovery-restart-proof-"));
  const databasePath = path.join(directory, "recovery.sqlite");
  let batchQueue = Promise.resolve();

  function open() {
    const sqlite = new DatabaseSync(databasePath);
    sqlite.exec("PRAGMA foreign_keys = ON;");
    const db = {
      prepare(sql) {
        return {
          bind(...values) {
            return {
              async first() { return sqlite.prepare(sql).get(...values) ?? null; },
              async all() { return { results: sqlite.prepare(sql).all(...values) }; },
              async run() {
                const result = sqlite.prepare(sql).run(...values);
                return { meta: { changes: Number(result.changes) } };
              }
            };
          }
        };
      },
      batch(statements) {
        const execute = async () => {
          sqlite.exec("BEGIN IMMEDIATE");
          try {
            const results = [];
            for (const statement of statements) results.push(await statement.run());
            sqlite.exec("COMMIT");
            return results;
          } catch (error) {
            sqlite.exec("ROLLBACK");
            throw error;
          }
        };
        const pending = batchQueue.then(execute, execute);
        batchQueue = pending.then(() => undefined, () => undefined);
        return pending;
      }
    };
    return { db, sqlite };
  }

  const initial = open();
  for (const migration of [
    "0000_create_agent_task_legacy_baseline.sql",
    "0006_durable_agent_task_recovery.sql",
    "0007_durable_agent_task_queue_inbox.sql",
    "0008_durable_agent_task_effect_journal.sql",
    "0009_durable_task_recovery_audit.sql"
  ]) {
    initial.sqlite.exec(fs.readFileSync(new URL(migration, root), "utf8"));
  }
  initial.sqlite.exec(fs.readFileSync(
    new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url),
    "utf8"
  ));
  initial.sqlite.prepare(`
    UPDATE agent_tasks
    SET agent_role = 'system_observer', status = 'processing',
      recovery_state = 'ready', attempts = 1, lease_token = ?,
      lease_generation = 4, lease_expires_at = '2026-12-22T00:45:00.000Z',
      heartbeat_at = '2026-12-22T00:30:00.000Z'
    WHERE id = 102
  `).run(leaseToken);
  initial.sqlite.close();

  return {
    open,
    cleanup() { fs.rmSync(directory, { recursive: true, force: true }); }
  };
}

async function seedEffect(db, state) {
  const prepared = await prepareAgentTaskEffect({
    db, taskId: 102, operationKey: "restart-proof:provider-operation",
    operationType: "provider.request", requestFingerprint: "d".repeat(64),
    attemptGeneration: 4, leaseToken, provider: "synthetic-provider",
    now: dispatchAt
  });
  if (state === "prepared") return prepared;
  const transition = await transitionAgentTaskEffect({
    db, taskId: 102, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 4,
    expectedState: "prepared", nextState: state, now: dispatchAt
  });
  assert.equal(transition.transitioned, true);
  return prepared;
}

function readTask(sqlite) {
  return sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 102").get();
}
function readAudit(sqlite) {
  return sqlite.prepare("SELECT * FROM agent_task_recovery_audit WHERE task_id = 102").all();
}

test("safe prepared intent survives process restart and is atomically moved to retry wait once", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    await seedEffect(connection.db, "prepared");
    connection.sqlite.close();
    connection = fixture.open();

    const recovered = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, random: () => 0.5, eventIdFactory
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "reclaim_ready");
    assert.equal(recovered.sideEffectOutcome, "not_started");
    assert.equal(readTask(connection.sqlite).recovery_state, "retry_wait");
    assert.equal(readAudit(connection.sqlite).length, 1);

    const evidence = await verifyAgentTaskRecoveryEvidence({ db: connection.db, taskId: 102 });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);

    const secondPass = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(secondPass.recovered, false);
    assert.equal(readAudit(connection.sqlite).length, 1);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});

test("ambiguous dispatch survives process restart and remains quarantined without duplicate audit", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    await seedEffect(connection.db, "dispatching");
    connection.sqlite.close();
    connection = fixture.open();

    const recovered = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "awaiting_reconciliation");
    assert.equal(recovered.sideEffectOutcome, "unknown");
    assert.equal(recovered.unresolvedEffectCount, 1);
    assert.equal(readTask(connection.sqlite).recovery_state, "awaiting_reconciliation");
    assert.equal(readTask(connection.sqlite).status, "failed");
    const effect = connection.sqlite.prepare("SELECT * FROM agent_task_effects WHERE task_id = 102").get();
    assert.equal(effect.state, "unknown");
    assert.equal(effect.last_lease_generation, 5);
    const effectEvents = connection.sqlite.prepare("SELECT from_state, to_state FROM agent_task_effect_events WHERE task_id = 102 ORDER BY rowid").all();
    assert.deepEqual(effectEvents.map(event => [event.from_state, event.to_state]), [[null, "prepared"], ["prepared", "dispatching"], ["dispatching", "unknown"]]);
    assert.equal(readAudit(connection.sqlite).length, 1);

    const evidence = await verifyAgentTaskRecoveryEvidence({ db: connection.db, taskId: 102 });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);

    const secondPass = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(secondPass.recovered, false);
    assert.equal(readAudit(connection.sqlite).length, 1);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent atomic recovery after restart commits one quarantine transition and one audit receipt", async () => {
  const fixture = createFixture();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    await seedEffect(setup.db, "dispatching");
    setup.sqlite.close();
    setup = null;
    recoveryA = fixture.open();
    recoveryB = fixture.open();

    const results = await Promise.all([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      })
    ]);

    assert.equal(results.filter(result => result.recovered).length, 1);
    assert.equal(results.filter(result => !result.recovered).length, 1);
    const winner = results.find(result => result.recovered);
    const loser = results.find(result => !result.recovered);
    assert.equal(winner.decision, "awaiting_reconciliation");
    assert.equal(winner.retryScheduled, false);
    assert.equal(winner.sideEffectOutcome, "unknown");
    assert.equal(loser.reason, "lease_changed_or_already_recovered");

    const task = readTask(recoveryA.sqlite);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);
    assert.equal(task.recovery_transition_id, null);
    assert.equal(readAudit(recoveryA.sqlite).length, 1);

    const effect = recoveryA.sqlite.prepare(
      "SELECT * FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effect.state, "unknown");
    assert.equal(effect.last_lease_generation, 5);
    assert.equal(effect.provider_operation_id, null);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: recoveryB.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);

    const repeated = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: recoveryB.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(repeated.recovered, false);
    assert.equal(repeated.reason, "task_not_recovery_eligible");
    assert.equal(readAudit(recoveryA.sqlite).length, 1);
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent safe retry recovery after restart queues one retry and writes one audit receipt", async () => {
  const fixture = createFixture();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    await seedEffect(setup.db, "prepared");
    setup.sqlite.close();
    setup = null;
    recoveryA = fixture.open();
    recoveryB = fixture.open();

    const results = await Promise.all([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, random: () => 0.5, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, random: () => 0.5, eventIdFactory
      })
    ]);

    assert.equal(results.filter(result => result.recovered).length, 1);
    assert.equal(results.filter(result => !result.recovered).length, 1);
    const winner = results.find(result => result.recovered);
    const loser = results.find(result => !result.recovered);
    assert.equal(winner.decision, "reclaim_ready");
    assert.equal(winner.retryScheduled, true);
    assert.equal(winner.sideEffectOutcome, "not_started");
    assert.equal(loser.reason, "lease_changed_or_already_recovered");

    const task = readTask(recoveryA.sqlite);
    assert.equal(task.status, "queued");
    assert.equal(task.recovery_state, "retry_wait");
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);
    assert.equal(task.next_attempt_at, winner.nextAttemptAt);
    assert.equal(readAudit(recoveryA.sqlite).length, 1);

    const effect = recoveryA.sqlite.prepare(
      "SELECT * FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effect.state, "prepared");
    assert.equal(effect.last_lease_generation, 4);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: recoveryB.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);

    const repeated = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: recoveryB.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(repeated.recovered, false);
    assert.equal(repeated.reason, "task_not_recovery_eligible");
    assert.equal(readAudit(recoveryA.sqlite).length, 1);
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent exhausted retry recovery after restart dead-letters once with one audit receipt", async () => {
  const fixture = createFixture();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    setup.sqlite.prepare("UPDATE agent_tasks SET attempts = 2 WHERE id = 102").run();
    setup.sqlite.close();
    setup = null;
    recoveryA = fixture.open();
    recoveryB = fixture.open();

    const results = await Promise.all([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      })
    ]);

    assert.equal(results.filter(result => result.recovered).length, 1);
    assert.equal(results.filter(result => !result.recovered).length, 1);
    const winner = results.find(result => result.recovered);
    const loser = results.find(result => !result.recovered);
    assert.equal(winner.decision, "dead_letter");
    assert.equal(winner.retryScheduled, false);
    assert.equal(loser.reason, "lease_changed_or_already_recovered");

    const task = readTask(recoveryA.sqlite);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "dead_letter");
    assert.equal(task.attempts, 2);
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);
    assert.equal(task.next_attempt_at, null);
    assert.equal(readAudit(recoveryA.sqlite).length, 1);
    assert.equal(readAudit(recoveryA.sqlite)[0].decision, "dead_letter");

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: recoveryB.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 0);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);

    const repeated = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: recoveryB.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(repeated.recovered, false);
    assert.equal(repeated.reason, "task_not_recovery_eligible");
    assert.equal(readAudit(recoveryA.sqlite).length, 1);
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent recovery after restart preserves lease and journal through audit outage then recovers once", async () => {
  const fixture = createFixture();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    await seedEffect(setup.db, "dispatching");
    setup.sqlite.exec(`
      CREATE TRIGGER reject_recovery_audit
      BEFORE INSERT ON agent_task_recovery_audit
      BEGIN SELECT RAISE(ABORT, 'synthetic audit outage'); END;
    `);
    setup.sqlite.close();
    setup = null;
    recoveryA = fixture.open();
    recoveryB = fixture.open();

    const failed = await Promise.allSettled([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      })
    ]);
    assert.equal(failed.filter(result => result.status === "rejected").length, 2);

    const unchanged = readTask(recoveryA.sqlite);
    assert.equal(unchanged.status, "processing");
    assert.equal(unchanged.recovery_state, "ready");
    assert.equal(unchanged.lease_generation, 4);
    assert.equal(unchanged.lease_token, leaseToken);
    assert.equal(readAudit(recoveryA.sqlite).length, 0);
    const unchangedEffect = recoveryA.sqlite.prepare(
      "SELECT * FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(unchangedEffect.state, "dispatching");
    assert.equal(unchangedEffect.last_lease_generation, 4);

    recoveryA.sqlite.exec("DROP TRIGGER reject_recovery_audit");
    const recovered = await Promise.all([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      })
    ]);
    assert.equal(recovered.filter(result => result.recovered).length, 1);
    assert.equal(recovered.filter(result => !result.recovered).length, 1);
    const winner = recovered.find(result => result.recovered);
    const loser = recovered.find(result => !result.recovered);
    assert.equal(winner.decision, "awaiting_reconciliation");
    assert.equal(winner.retryScheduled, false);
    assert.equal(loser.reason, "lease_changed_or_already_recovered");

    const task = readTask(recoveryA.sqlite);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);
    assert.equal(readAudit(recoveryA.sqlite).length, 1);
    const effect = recoveryA.sqlite.prepare(
      "SELECT * FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effect.state, "unknown");
    assert.equal(effect.last_lease_generation, 5);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: recoveryB.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("audit outage survives a second process restart before concurrent recovery commits once", async () => {
  const fixture = createFixture();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    await seedEffect(setup.db, "dispatching");
    setup.sqlite.exec(`
      CREATE TRIGGER reject_recovery_audit
      BEFORE INSERT ON agent_task_recovery_audit
      BEGIN SELECT RAISE(ABORT, 'synthetic audit outage'); END;
    `);
    setup.sqlite.close();
    setup = null;

    recoveryA = fixture.open();
    recoveryB = fixture.open();
    const failed = await Promise.allSettled([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      })
    ]);
    assert.equal(failed.filter(result => result.status === "rejected").length, 2);

    const beforeSecondRestart = readTask(recoveryA.sqlite);
    assert.equal(beforeSecondRestart.status, "processing");
    assert.equal(beforeSecondRestart.recovery_state, "ready");
    assert.equal(beforeSecondRestart.lease_generation, 4);
    assert.equal(beforeSecondRestart.lease_token, leaseToken);
    assert.equal(readAudit(recoveryA.sqlite).length, 0);
    const journalBeforeRestart = recoveryA.sqlite.prepare(
      "SELECT state, last_lease_generation FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(journalBeforeRestart.state, "dispatching");
    assert.equal(journalBeforeRestart.last_lease_generation, 4);

    recoveryA.sqlite.close();
    recoveryB.sqlite.close();
    recoveryA = null;
    recoveryB = null;

    recoveryA = fixture.open();
    recoveryB = fixture.open();
    const persistedOutage = recoveryA.sqlite.prepare(
      "SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'trigger' AND name = 'reject_recovery_audit'"
    ).get();
    assert.equal(persistedOutage.count, 1);
    assert.equal(readTask(recoveryA.sqlite).lease_generation, 4);
    assert.equal(readTask(recoveryA.sqlite).lease_token, leaseToken);
    assert.equal(readAudit(recoveryA.sqlite).length, 0);
    const journalAfterRestart = recoveryA.sqlite.prepare(
      "SELECT state, last_lease_generation FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(journalAfterRestart.state, "dispatching");
    assert.equal(journalAfterRestart.last_lease_generation, 4);

    recoveryA.sqlite.exec("DROP TRIGGER reject_recovery_audit");
    const recovered = await Promise.all([
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryA.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: recoveryB.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      })
    ]);
    assert.equal(recovered.filter(result => result.recovered).length, 1);
    assert.equal(recovered.filter(result => !result.recovered).length, 1);
    const winner = recovered.find(result => result.recovered);
    const loser = recovered.find(result => !result.recovered);
    assert.equal(winner.decision, "awaiting_reconciliation");
    assert.equal(winner.retryScheduled, false);
    assert.equal(loser.reason, "lease_changed_or_already_recovered");

    const task = readTask(recoveryA.sqlite);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);
    assert.equal(readAudit(recoveryA.sqlite).length, 1);
    const effect = recoveryA.sqlite.prepare(
      "SELECT state, last_lease_generation FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effect.state, "unknown");
    assert.equal(effect.last_lease_generation, 5);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: recoveryB.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("committed recovery audit receipt and quarantine survive a subsequent process restart", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    await seedEffect(connection.db, "dispatching");
    const recovered = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "awaiting_reconciliation");
    assert.equal(recovered.retryScheduled, false);
    assert.equal(readAudit(connection.sqlite).length, 1);

    connection.sqlite.close();
    connection = fixture.open();

    const task = readTask(connection.sqlite);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);
    assert.equal(readAudit(connection.sqlite).length, 1);

    const effect = connection.sqlite.prepare(
      "SELECT state, last_lease_generation FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effect.state, "unknown");
    assert.equal(effect.last_lease_generation, 5);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: connection.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);

    const repeated = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(repeated.recovered, false);
    assert.equal(repeated.reason, "task_not_recovery_eligible");
    assert.equal(readAudit(connection.sqlite).length, 1);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("recovery audit receipt identity and append-only fields survive process restart", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    await seedEffect(connection.db, "dispatching");
    const recovered = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.auditEventId, "c".repeat(32));

    const expectedReceipt = {
      event_id: "c".repeat(32),
      task_id: 102,
      agent_id: "system_observer",
      stage: "recover",
      decision: "awaiting_reconciliation",
      reason_code: "reconciliation_required",
      observed_at: now
    };
    const receiptBeforeRestart = connection.sqlite.prepare(`
      SELECT event_id, task_id, agent_id, stage, decision, reason_code, observed_at
      FROM agent_task_recovery_audit WHERE task_id = 102
    `).get();
    assert.deepEqual({ ...receiptBeforeRestart }, expectedReceipt);

    connection.sqlite.close();
    connection = fixture.open();

    const receiptAfterRestart = connection.sqlite.prepare(`
      SELECT event_id, task_id, agent_id, stage, decision, reason_code, observed_at
      FROM agent_task_recovery_audit WHERE task_id = 102
    `).get();
    assert.deepEqual({ ...receiptAfterRestart }, expectedReceipt);

    assert.throws(() => connection.sqlite.prepare(`
      UPDATE agent_task_recovery_audit
      SET decision = 'reclaim_ready'
      WHERE event_id = ?
    `).run(expectedReceipt.event_id), /append-only/);
    assert.throws(() => connection.sqlite.prepare(`
      DELETE FROM agent_task_recovery_audit WHERE event_id = ?
    `).run(expectedReceipt.event_id), /append-only/);

    const receiptAfterRejectedMutation = connection.sqlite.prepare(`
      SELECT event_id, task_id, agent_id, stage, decision, reason_code, observed_at
      FROM agent_task_recovery_audit WHERE task_id = 102
    `).get();
    assert.deepEqual({ ...receiptAfterRejectedMutation }, expectedReceipt);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: connection.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("audit event ID collision rolls back recovery atomically and survives process restart", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    await seedEffect(connection.db, "dispatching");
    const collisionReceipt = {
      event_id: "c".repeat(32),
      task_id: 102,
      agent_id: "system_observer",
      stage: "recover",
      decision: "awaiting_reconciliation",
      reason_code: "reconciliation_required",
      observed_at: now
    };
    connection.sqlite.prepare(`
      INSERT INTO agent_task_recovery_audit (
        event_id, task_id, agent_id, stage, decision, reason_code, observed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      collisionReceipt.event_id, collisionReceipt.task_id,
      collisionReceipt.agent_id, collisionReceipt.stage,
      collisionReceipt.decision, collisionReceipt.reason_code,
      collisionReceipt.observed_at
    );

    await assert.rejects(
      recoverExpiredAgentTaskLeaseWithAtomicAudit({
        db: connection.db, taskId: 102, agentId: "system_observer",
        now, eventIdFactory
      }),
      /UNIQUE constraint failed/
    );

    const taskBeforeRestart = readTask(connection.sqlite);
    assert.equal(taskBeforeRestart.status, "processing");
    assert.equal(taskBeforeRestart.recovery_state, "ready");
    assert.equal(taskBeforeRestart.lease_generation, 4);
    assert.equal(taskBeforeRestart.lease_token, leaseToken);
    assert.equal(taskBeforeRestart.recovery_transition_id, null);
    const effectBeforeRestart = connection.sqlite.prepare(
      "SELECT state, last_lease_generation FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effectBeforeRestart.state, "dispatching");
    assert.equal(effectBeforeRestart.last_lease_generation, 4);
    assert.equal(readAudit(connection.sqlite).length, 1);

    connection.sqlite.close();
    connection = fixture.open();

    const taskAfterRestart = readTask(connection.sqlite);
    assert.equal(taskAfterRestart.status, "processing");
    assert.equal(taskAfterRestart.recovery_state, "ready");
    assert.equal(taskAfterRestart.lease_generation, 4);
    assert.equal(taskAfterRestart.lease_token, leaseToken);
    assert.equal(taskAfterRestart.recovery_transition_id, null);
    const effectAfterRestart = connection.sqlite.prepare(
      "SELECT state, last_lease_generation FROM agent_task_effects WHERE task_id = 102"
    ).get();
    assert.equal(effectAfterRestart.state, "dispatching");
    assert.equal(effectAfterRestart.last_lease_generation, 4);
    assert.equal(readAudit(connection.sqlite).length, 1);

    const persistedReceipt = connection.sqlite.prepare(`
      SELECT event_id, task_id, agent_id, stage, decision, reason_code, observed_at
      FROM agent_task_recovery_audit WHERE event_id = ?
    `).get(collisionReceipt.event_id);
    assert.deepEqual({ ...persistedReceipt }, collisionReceipt);

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: connection.db, taskId: 102
    });
    assert.equal(evidence.verified, true);
    assert.equal(evidence.effectCount, 1);
    assert.equal(evidence.auditCount, 1);
    assert.deepEqual(evidence.issues, []);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("recovery audit tampering is detected by evidence verification after process restart", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  try {
    await seedEffect(connection.db, "dispatching");
    const recovered = await recoverExpiredAgentTaskLeaseWithAtomicAudit({
      db: connection.db, taskId: 102, agentId: "system_observer",
      now, eventIdFactory
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "awaiting_reconciliation");
    assert.equal(readAudit(connection.sqlite).length, 1);

    const auditTriggers = connection.sqlite.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'agent_task_recovery_audit'"
    ).all();
    assert.ok(auditTriggers.length > 0);
    for (const trigger of auditTriggers) {
      connection.sqlite.exec(`DROP TRIGGER "${trigger.name.replaceAll('"', '""')}"`);
    }

    connection.sqlite.prepare(
      "UPDATE agent_task_recovery_audit SET decision = 'tampered_decision' WHERE task_id = 102"
    ).run();
    assert.equal(readAudit(connection.sqlite).length, 1);

    connection.sqlite.close();
    connection = fixture.open();

    const task = readTask(connection.sqlite);
    assert.equal(task.status, "failed");
    assert.equal(task.recovery_state, "awaiting_reconciliation");
    assert.equal(task.lease_generation, 5);
    assert.equal(task.lease_token, null);

    const tamperedReceipt = readAudit(connection.sqlite)[0];
    assert.equal(tamperedReceipt.decision, "tampered_decision");

    const evidence = await verifyAgentTaskRecoveryEvidence({
      db: connection.db, taskId: 102
    });
    assert.equal(evidence.verified, false);
    assert.ok(evidence.issues.some(item => item.code === "recovery_audit_record_invalid"));
    assert.ok(evidence.issues.some(item => item.code === "recovery_state_audit_decision_mismatch"));
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});
