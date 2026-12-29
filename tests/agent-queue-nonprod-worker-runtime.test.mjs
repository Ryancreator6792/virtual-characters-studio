import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import worker from "../src/agents/agent-queue-nonprod-worker.js";

const config = JSON.parse(fs.readFileSync(
  new URL("../wrangler.agent-queue-nonprod-worker.jsonc", import.meta.url),
  "utf8"
));

test("dedicated Worker config routes exhausted Nonprod deliveries to an isolated DLQ", () => {
  assert.equal(config.name, "vcs-agent-queue-consumer-nonprod");
  assert.equal(config.main, "src/agents/agent-queue-nonprod-worker.js");
  assert.equal(config.account_id, "a1e4daaab4f7530b73066d440323d390");
  assert.deepEqual(config.d1_databases, [{
    binding: "DB",
    database_name: "vcs-agent-queue-nonprod",
    database_id: "436b1bbd-a360-40f4-9777-eb7c550e0c61"
  }]);
  assert.deepEqual(config.queues.consumers, [{
    queue: "vcs-agent-task-dispatch-nonprod",
    max_batch_size: 10,
    max_batch_timeout: 5,
    max_retries: 3,
    dead_letter_queue: "vcs-agent-task-dispatch-nonprod-dlq"
  }]);
  assert.equal(config.queues.producers, undefined);
  assert.equal(config.routes, undefined);
  assert.equal(config.workers_dev, undefined);
  assert.equal(config.ai, undefined);
  assert.equal(config.r2_buckets, undefined);
});

function queueMessage(body) {
  const calls = [];
  return {
    body,
    calls,
    ack: async () => { calls.push("ack"); },
    retry: async options => { calls.push(["retry", options]); }
  };
}

test("actual Nonprod Worker entrypoint retries malformed input without D1 access", async () => {
  let d1Touched = false;
  const env = {
    DB: {
      prepare() {
        d1Touched = true;
        throw new Error("Malformed messages must not access D1.");
      }
    }
  };
  const message = queueMessage({ eventId: "invalid-envelope" });

  const result = await worker.queue({ messages: [message] }, env);

  assert.deepEqual(result, { received: 1, acknowledged: 0, retried: 1 });
  assert.deepEqual(message.calls, [["retry", { delaySeconds: 30 }]]);
  assert.equal(d1Touched, false);
});

test("actual Nonprod Worker entrypoint routes a valid envelope into trusted D1 lookup", async () => {
  const statements = [];
  const env = {
    DB: {
      prepare(sql) {
        statements.push(sql);
        return {
          bind() { return this; },
          async first() { return null; }
        };
      }
    }
  };
  const message = queueMessage({
    eventId: "evt_nonprod_runtime_integration_001",
    taskId: 501,
    idempotencyKey: "nonprod-runtime-test:501",
    eventType: "agent_task_dispatch",
    payloadJson: '{"version":1,"taskId":501,"eventId":"evt_nonprod_runtime_integration_001"}'
  });

  const result = await worker.queue({ messages: [message] }, env);

  assert.deepEqual(result, { received: 1, acknowledged: 1, retried: 0 });
  assert.deepEqual(message.calls, ["ack"]);
  assert.equal(statements.length, 2);
  assert.ok(statements.some(sql => /FROM agent_task_outbox/.test(sql) && /INNER JOIN agent_tasks/.test(sql)));
  assert.ok(statements.every(sql => /FROM agent_task_outbox/.test(sql) && /INNER JOIN agent_tasks/.test(sql)));
});
