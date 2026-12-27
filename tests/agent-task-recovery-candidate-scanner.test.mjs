import test from "node:test";
import assert from "node:assert/strict";
import { scanDurableTaskRecoveryCandidates } from "../src/agents/agent-task-recovery-candidate-scanner.js";

const NOW = "2026-12-27T20:00:00.000Z";
const CANDIDATE = { task_id: 41, agent_id: "technology_operator", status: "processing",
  recovery_state: "ready", candidate_reason: "expired_lease", priority: 8,
  created_at: "2026-12-27T18:00:00.000Z", due_at: "2026-12-27T19:00:00.000Z" };

function database(rows) {
  const calls = [];
  return { calls, prepare(sql) {
    calls.push({ sql });
    return { bind(...values) { calls.push({ values }); return { async all() { return { results: rows }; } }; } };
  }};
}

test("returns a bounded, read-only recovery candidate snapshot with provenance", async () => {
  const db = database([CANDIDATE, { ...CANDIDATE, task_id: 42, status: "queued",
    recovery_state: "retry_wait", candidate_reason: "retry_due" }]);
  const result = await scanDurableTaskRecoveryCandidates({ db, now: NOW, limit: 1 });
  assert.equal(result.observedAt, NOW);
  assert.deepEqual(result.source, ["agent_tasks"]);
  assert.equal(result.readOnly, true);
  assert.equal(result.count, 1);
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.candidates[0], { taskId: 41, agentId: "technology_operator",
    status: "processing", recoveryState: "ready", reason: "expired_lease", priority: 8,
    createdAt: CANDIDATE.created_at, dueAt: CANDIDATE.due_at });
  assert.deepEqual(db.calls[1].values, [NOW, NOW, 2]);
  assert.match(db.calls[0].sql, /UNION ALL/);
  assert.match(db.calls[0].sql, /lease_expires_at <= \?/);
  assert.match(db.calls[0].sql, /next_attempt_at <= \?/);
  assert.doesNotMatch(db.calls[0].sql, /UPDATE|INSERT|DELETE|lease_token\s*,|payload_json/i);
});

test("returns an empty snapshot without inventing recovery work", async () => {
  const result = await scanDurableTaskRecoveryCandidates({ db: database([]), now: NOW });
  assert.deepEqual(result.candidates, []);
  assert.equal(result.count, 0);
  assert.equal(result.hasMore, false);
});

test("rejects invalid limits, timestamps, and malformed candidate rows", async () => {
  for (const limit of [0, 26, 1.5, "10"]) {
    await assert.rejects(() => scanDurableTaskRecoveryCandidates({ db: database([]), limit, now: NOW }));
  }
  await assert.rejects(() => scanDurableTaskRecoveryCandidates({ db: database([]), now: "invalid" }));
  await assert.rejects(() => scanDurableTaskRecoveryCandidates({
    db: database([{ ...CANDIDATE, recovery_state: "completed" }]), now: NOW
  }));
  await assert.rejects(() => scanDurableTaskRecoveryCandidates({
    db: database([{ ...CANDIDATE, priority: 99 }]), now: NOW
  }));
});
