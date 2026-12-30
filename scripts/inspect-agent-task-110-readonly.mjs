import { pathToFileURL } from "node:url";

const TARGET = Object.freeze({
  accountId: "a1e4daaab4f7530b73066d440323d390",
  databaseId: "436b1bbd-a360-40f4-9777-eb7c550e0c61",
  databaseName: "vcs-agent-queue-nonprod",
  taskId: 110,
  scope: "nonprod-expired-lease-recovery-smoke-v1",
  idempotencyKey: "candidate:52709930000",
  sourceRunId: "52709930000"
});
const API = "https://api.cloudflare.com/client/v4";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function validate({ token, confirmation }) {
  assert(typeof token === "string" && token.trim(), "Cloudflare Nonprod token is required.");
  assert(confirmation === "READ_ONLY_TASK110_IDENTITY", "Task110 read-only confirmation is missing.");
}
async function request(fetchImpl, token, path, options = {}) {
  const response = await fetchImpl(API + path, {
    method: options.method || "GET",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare read returned non-JSON response (HTTP ${response.status}).`);
  }
  if (!response.ok || payload?.success !== true) {
    const details = Array.isArray(payload?.errors)
      ? payload.errors.map(item => ({
          code: item?.code ?? null,
          message: typeof item?.message === "string"
            ? item.message.slice(0, 500) : null
        }))
      : [];
    const messages = Array.isArray(payload?.messages)
      ? payload.messages.slice(0, 3).map(item =>
          typeof item?.message === "string" ? item.message.slice(0, 300) : null)
      : [];
    throw new Error(`Cloudflare read failed (HTTP ${response.status}; path ${path}; errors ${JSON.stringify(details)}; messages ${JSON.stringify(messages)}).`);
  }
  return payload.result;
}
async function select(fetchImpl, token, sql, params = []) {
  assert(/^\s*SELECT\b/i.test(sql), "Task110 diagnostic SQL must be SELECT-only.");
  const result = await request(fetchImpl, token,
    `/accounts/${TARGET.accountId}/d1/database/${TARGET.databaseId}/query`,
    { method: "POST", body: { sql, params } });
  assert(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
    "D1 read response was incomplete.");
  return result[0].results || [];
}
export async function inspectTask110ReadOnly({
  token, confirmation, fetchImpl = fetch, clock = () => new Date()
} = {}) {
  validate({ token, confirmation });
  assert(typeof fetchImpl === "function" && typeof clock === "function",
    "Trusted fetch and clock functions are required.");
  const db = await request(fetchImpl, token,
    `/accounts/${TARGET.accountId}/d1/database/${TARGET.databaseId}`);
  assert(db?.uuid === TARGET.databaseId && db?.name === TARGET.databaseName,
    "Pinned Nonprod D1 identity mismatch.");

  const tasks = await select(fetchImpl, token, `
    SELECT id, agent_role, task_type, input_data, status, attempts,
      recovery_state, lease_token, lease_expires_at, lease_generation,
      recovery_transition_id, next_attempt_at, idempotency_scope, idempotency_key
    FROM agent_tasks WHERE id = ? LIMIT 2
  `, [TARGET.taskId]);
  assert(tasks.length === 1, "Task110 must resolve to exactly one row.");
  const task = tasks[0];
  const identity = {
    id: Number(task.id),
    agentRole: task.agent_role,
    taskType: task.task_type,
    idempotencyScope: task.idempotency_scope,
    idempotencyKey: task.idempotency_key
  };
  const expectedIdentity = {
    id: TARGET.taskId,
    agentRole: "system_observer",
    taskType: "agent_registry_snapshot",
    idempotencyScope: TARGET.scope,
    idempotencyKey: TARGET.idempotencyKey
  };
  const identityMatches = Object.keys(expectedIdentity).every(
    key => identity[key] === expectedIdentity[key]
  );
  assert(identityMatches,
    `Task110 identity mismatch (read-only; no changes made): ${JSON.stringify({
      expected: expectedIdentity, observed: identity
    })}`);
  assert(task.status === "queued" && task.recovery_state === "retry_wait" &&
    Number(task.lease_generation) === 2 &&
    task.lease_token === null && task.lease_expires_at === null &&
    task.recovery_transition_id === null,
    "Task110 state changed; refusing to declare it ready.");
  let input;
  try {
    input = JSON.parse(task.input_data);
  } catch {
    throw new Error("Task110 input provenance is not valid JSON (read-only; no changes made).");
  }
  const expectedProvenance = {
    requestedBy: "github_actions_recovery_smoke",
    purpose: "controlled_expired_lease_recovery_candidate",
    runId: TARGET.sourceRunId
  };
  const observedProvenance = {
    requestedBy: input?.requestedBy ?? null,
    purpose: input?.purpose ?? null,
    runId: input?.runId ?? null
  };
  const provenanceMatches = Object.keys(expectedProvenance).every(
    key => observedProvenance[key] === expectedProvenance[key]
  );
  assert(provenanceMatches,
    `Task110 input provenance mismatch (read-only; no changes made): ${JSON.stringify({
      expected: expectedProvenance, observed: observedProvenance
    })}`);

  const audit = await select(fetchImpl, token, `
    SELECT event_id, agent_id, stage, decision, reason_code
    FROM agent_task_recovery_audit WHERE task_id = ? ORDER BY rowid
  `, [TARGET.taskId]);
  assert(audit.length === 1 && /^[0-9a-f]{32}$/.test(audit[0].event_id) &&
    audit[0].agent_id === "system_observer" && audit[0].stage === "recover" &&
    audit[0].decision === "reclaim_ready" &&
    audit[0].reason_code === "expired_lease_requires_side_effect_journal_and_retry_policy",
    "Task110 recovery audit is missing or unexpected.");
  const effects = await select(fetchImpl, token, `
    SELECT COUNT(*) AS effect_count FROM agent_task_effects WHERE task_id = ?
  `, [TARGET.taskId]);
  assert(effects.length === 1 && Number(effects[0].effect_count) === 0,
    "Task110 has effect journal entries; execution must remain blocked.");

  const now = clock();
  const nowMs = Date.parse(now);
  const dueAtMs = Date.parse(task.next_attempt_at);
  assert(Number.isFinite(nowMs) && Number.isFinite(dueAtMs),
    "Task110 retry timestamp or diagnostic clock is invalid.");
  return Object.freeze({
    mode: "read_only",
    task: {
      id: TARGET.taskId,
      agentRole: task.agent_role,
      taskType: task.task_type,
      status: task.status,
      recoveryState: task.recovery_state,
      attempts: Number(task.attempts),
      leaseGeneration: Number(task.lease_generation),
      leaseCleared: task.lease_token === null && task.lease_expires_at === null,
      nextAttemptAt: task.next_attempt_at,
      retryDue: dueAtMs <= nowMs,
      inputProvenance: input
    },
    recoveryAudit: audit[0],
    effectCount: Number(effects[0].effect_count),
    safety: {
      d1Writes: false, queueApiCalls: false, queuePublish: false,
      taskExecution: false, productionTouched: false
    }
  });
}
async function main() {
  try {
    const report = await inspectTask110ReadOnly({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      confirmation: process.env.TASK110_DIAGNOSTIC_CONFIRMATION
    });
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Task110 read-only diagnostic failed.");
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
