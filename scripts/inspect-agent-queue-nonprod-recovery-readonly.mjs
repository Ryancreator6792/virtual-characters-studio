import { pathToFileURL } from "node:url";

const TARGET = Object.freeze({
  accountId: "a1e4daaab4f7530b73066d440323d390",
  databaseId: "436b1bbd-a360-40f4-9777-eb7c550e0c61",
  databaseName: "vcs-agent-queue-nonprod",
  queueId: "3cf20668c6ad4f439e8e245fc44b9d4e",
  queueName: "vcs-agent-task-dispatch-nonprod",
  runId: "52709930000",
  scope: "nonprod-expired-lease-recovery-smoke-v1"
});
const API = "https://api.cloudflare.com/client/v4";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function validate({ token, confirmation, runId }) {
  assert(typeof token === "string" && token.trim(), "Cloudflare Nonprod read token is required.");
  assert(confirmation === "READ_ONLY_NONPROD_RECOVERY_DIAGNOSTIC", "Read-only confirmation is missing.");
  assert(runId === TARGET.runId, "This diagnostic is locked to the failed run identity.");
}
async function request(fetchImpl, token, path, options = {}) {
  const response = await fetchImpl(API + path, {
    method: options.method || "GET",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const payload = await response.json();
  assert(response.ok && payload?.success === true,
    `Cloudflare read failed (HTTP ${response.status}): ${(payload?.errors || []).map(x => x.message || x.code).join("; ")}`);
  return payload.result;
}
async function select(fetchImpl, token, sql, params = []) {
  assert(/^\\s*SELECT\\b/i.test(sql), "Diagnostic SQL must be SELECT-only.");
  const result = await request(fetchImpl, token,
    `/accounts/${TARGET.accountId}/d1/database/${TARGET.databaseId}/query`,
    { method: "POST", body: { sql, params } });
  assert(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
    "D1 read response was incomplete.");
  return result[0].results || [];
}
export async function runReadOnlyDiagnostic({
  token, confirmation, runId, fetchImpl = fetch, sleepImpl = delay
} = {}) {
  validate({ token, confirmation, runId });
  const db = await request(fetchImpl, token, `/accounts/${TARGET.accountId}/d1/database/${TARGET.databaseId}`);
  assert(db?.uuid === TARGET.databaseId && db?.name === TARGET.databaseName, "D1 identity mismatch.");
  const queue = await request(fetchImpl, token, `/accounts/${TARGET.accountId}/queues/${TARGET.queueId}`);
  assert(queue?.queue_id === TARGET.queueId && queue?.queue_name === TARGET.queueName, "Queue identity mismatch.");

  const params = [TARGET.scope, `candidate:${TARGET.runId}`, `trigger:${TARGET.runId}`];
  const tasks = await select(fetchImpl, token, `
    SELECT id, agent_role, task_type, status, attempts, recovery_state,
      lease_token, lease_expires_at, lease_generation, next_attempt_at,
      idempotency_key, created_at, updated_at
    FROM agent_tasks
    WHERE idempotency_scope = ? AND idempotency_key IN (?, ?)
    ORDER BY id
  `, params);
  const candidate = tasks.find(row => row.idempotency_key === `candidate:${TARGET.runId}`) || null;
  const trigger = tasks.find(row => row.idempotency_key === `trigger:${TARGET.runId}`) || null;
  const candidateId = candidate?.id ?? -1;
  const triggerId = trigger?.id ?? -1;
  const audit = candidateId < 0 ? [] : await select(fetchImpl, token,
    "SELECT * FROM agent_task_recovery_audit WHERE task_id = ? ORDER BY rowid", [candidateId]);
  const effects = candidateId < 0 ? [] : await select(fetchImpl, token,
    "SELECT * FROM agent_task_effects WHERE task_id = ? ORDER BY rowid", [candidateId]);
  const inbox = triggerId < 0 ? [] : await select(fetchImpl, token,
    "SELECT * FROM agent_task_queue_inbox WHERE task_id = ? ORDER BY rowid", [triggerId]);
  const outbox = triggerId < 0 ? [] : await select(fetchImpl, token,
    "SELECT * FROM agent_task_outbox WHERE task_id = ? ORDER BY rowid", [triggerId]);

  const samples = [];
  for (let i = 0; i < 5; i += 1) {
    const metrics = await request(fetchImpl, token,
      `/accounts/${TARGET.accountId}/queues/${TARGET.queueId}/metrics`);
    samples.push({
      sampledAt: new Date().toISOString(),
      backlogCount: Number(metrics?.backlog_count),
      backlogBytes: Number(metrics?.backlog_bytes),
      oldestMessageTimestampMs: Number(metrics?.oldest_message_timestamp_ms)
    });
    if (i < 4) await sleepImpl(3000);
  }
  assert(samples.every(x => Number.isSafeInteger(x.backlogCount) && x.backlogCount >= 0),
    "Queue returned invalid backlog samples.");
  return {
    mode: "read_only",
    runId: TARGET.runId,
    resources: { database: db.name, queue: queue.queue_name },
    tasks: { candidate, trigger },
    recoveryAudit: audit,
    candidateEffects: effects,
    triggerInbox: inbox,
    triggerOutbox: outbox,
    queueMetricSamples: samples,
    queueMetricInterpretation: "Cloudflare documents backlog metrics as best-effort and potentially approximate; samples are observations, not a message listing.",
    safety: {
      d1Writes: false, queuePublish: false, queuePull: false,
      queueAcknowledge: false, queuePurge: false, dlqAccess: false,
      taskExecution: false, productionTouched: false
    }
  };
}
async function main() {
  try {
    const report = await runReadOnlyDiagnostic({
      token: process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN,
      confirmation: process.env.DIAGNOSTIC_CONFIRMATION,
      runId: process.env.TARGET_RUN_ID
    });
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Read-only diagnostic failed.");
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
