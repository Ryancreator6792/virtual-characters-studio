import test from "node:test";
import assert from "node:assert/strict";

import {
  scanDurableTaskRecoveryCandidates
} from "../src/agents/agent-task-recovery-candidate-scanner.js";

const now = "2026-12-21T12:00:00.000Z";

function database(rows = []) {
  const calls = [];
  return {
    calls,
    db: {
      prepare(sql) {
        calls.push({ sql: sql.replace(/\s+/g, " ").trim(), values: null });
        const call = calls.at(-1);
        return {
          bind(...values) { call.values = values; return this; },
          async all() { return { results: rows }; }
        };
      }
    }
  };
}

const validExpiredLease = {
  task_id: 12, agent_id: "technology_operator", status: "processing",
  recovery_state: "ready", lease_generation: 3, candidate_reason: "expired_lease", priority: 7,
  created_at: "2026-12-21T10:00:00.000Z", due_at: "2026-12-21T11:00:00.000Z"
};

test("returns bounded minimal metadata for expired leases and due retries", async () => {
  const rows = [
    {
      task_id: 7, agent_id: "system_observer", status: "processing",
      recovery_state: "ready", lease_generation: 4, candidate_reason: "expired_lease",
      priority: 8, created_at: "2026-12-21T10:00:00.000Z",
      due_at: "2026-12-21T11:59:00.000Z"
    },
    {
      task_id: 9, agent_id: "system_observer", status: "queued",
      recovery_state: "retry_wait", lease_generation: 2, candidate_reason: "retry_due",
      priority: 5, created_at: "2026-12-21T10:30:00.000Z",
      due_at: "2026-12-21T11:58:00.000Z"
    }
  ];
  const h = database(rows);
  const result = await scanDurableTaskRecoveryCandidates({ db: h.db, now, limit: 5 });

  assert.equal(result.observedAt, now);
  assert.equal(result.count, 2);
  assert.equal(result.readOnly, true);
  assert.deepEqual(result.source, ["agent_tasks"]);
  assert.equal(result.hasMore, false);
  assert.deepEqual(result.candidates.map(item => item.reason), ["expired_lease", "retry_due"]);
  assert.equal(result.candidates[0].taskId, 7);
  assert.equal(result.candidates[0].leaseGeneration, 4);
  assert.equal(result.candidates[1].leaseGeneration, 2);
  assert.equal("leaseToken" in result.candidates[0], false);
  assert.equal("leaseGeneration" in result.candidates[0], true);
  assert.equal("inputData" in result.candidates[0], false);
  assert.equal("checkpoint" in result.candidates[0], false);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0].values, [now, now, 6]);
  assert.match(h.calls[0].sql, /^SELECT /);
  assert.match(h.calls[0].sql, /status = 'processing' AND recovery_state = 'ready'/);
  assert.match(h.calls[0].sql, /lease_generation/);
  assert.match(h.calls[0].sql, /status = 'queued' AND recovery_state = 'retry_wait'/);
  assert.match(h.calls[0].sql, /UNION ALL/);
  assert.match(h.calls[0].sql, /ORDER BY priority DESC, created_at ASC, task_id ASC LIMIT \\?/);
});

test("empty candidate set returns a stable empty result", async () => {
  const h = database([]);
  const result = await scanDurableTaskRecoveryCandidates({ db: h.db, now });
  assert.deepEqual(result.candidates, []);
  assert.equal(result.count, 0);
  assert.equal(result.limit, 10);
});

test("rejects invalid database, timestamp and unsafe limits before querying", async () => {
  await assert.rejects(
    scanDurableTaskRecoveryCandidates({ db: null, now }),
    /valid D1 database/
  );
  const h = database([]);
  await assert.rejects(
    scanDurableTaskRecoveryCandidates({ db: h.db, now: "not-a-date" }),
    /valid timestamp/
  );
  for (const limit of [0, 26, 1.5, "10"]) {
    await assert.rejects(
      scanDurableTaskRecoveryCandidates({ db: h.db, now, limit }),
      /between 1 and 25/
    );
  }
  assert.equal(h.calls.length, 0);
});

test("hard limit cannot be raised above 25", async () => {
  const h = database([]);
  const result = await scanDurableTaskRecoveryCandidates({ db: h.db, now, limit: 25 });
  assert.equal(result.limit, 25);
  assert.equal(h.calls[0].values[2], 26);
  await assert.rejects(
    scanDurableTaskRecoveryCandidates({ db: h.db, now, limit: 100 }),
    /between 1 and 25/
  );
  assert.equal(h.calls.length, 1);
});

test("uses bounded look-ahead and rejects malformed candidate rows", async () => {
  const h = database([validExpiredLease, { ...validExpiredLease, task_id: 13 }]);
  const result = await scanDurableTaskRecoveryCandidates({ db: h.db, now, limit: 1 });
  assert.equal(result.count, 1);
  assert.equal(result.hasMore, true);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(h.calls[0].values, [now, now, 2]);

  const malformed = database([{ ...validExpiredLease, recovery_state: "completed" }]);
  await assert.rejects(
    scanDurableTaskRecoveryCandidates({ db: malformed.db, now }),
    /invalid data/
  );
});

test("rejects expired processing candidates without a positive lease generation", async () => {
  for (const lease_generation of [0, -1, null, 1.5]) {
    const h = database([{ ...validExpiredLease, lease_generation }]);
    await assert.rejects(
      scanDurableTaskRecoveryCandidates({ db: h.db, now }),
      /invalid data/
    );
  }
});

test("rejects non-canonical or invalid due timestamps before returning recovery candidates", async () => {
  for (const due_at of ["not-a-date", "2026-12-21 11:00:00", "2026-12-21T11:00:00Z", ""]) {
    const h = database([{ ...validExpiredLease, due_at }]);
    await assert.rejects(
      scanDurableTaskRecoveryCandidates({ db: h.db, now }),
      /invalid data/
    );
  }
});

test("rejects padded agent identities instead of normalizing task ownership", async () => {
  const h = database([{ ...validExpiredLease, agent_id: " system_observer " }]);
  await assert.rejects(
    scanDurableTaskRecoveryCandidates({ db: h.db, now }),
    /invalid data/
  );
});

test("returns a stable read-only empty snapshot with provenance", async () => {
  const h = database([]);
  const result = await scanDurableTaskRecoveryCandidates({ db: h.db, now });
  assert.equal(result.readOnly, true);
  assert.deepEqual(result.source, ["agent_tasks"]);
  assert.equal(result.hasMore, false);
  assert.equal(result.count, 0);
});
