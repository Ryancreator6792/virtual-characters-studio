import test from "node:test";
import assert from "node:assert/strict";

import {
  createIdempotentAgentTask
} from "../src/agents/agent-task-idempotency-store.js";

function createDatabase() {
  const rows = new Map();
  const keys = new Map();
  let nextId = 1;

  const db = {
    prepare(sql) {
      let values = [];
      const normalized = sql.replace(/\\s+/g, " ").trim();
      return {
        bind(...args) { values = args; return this; },
        async run() {
          if (normalized.startsWith("INSERT INTO agent_tasks")) {
            const [projectId, characterId, contentId, agentRole, taskType,
              inputData, status, priority, scope, key, fingerprint] = values;
            const composite = scope + "\\u0000" + key;
            if (keys.has(composite)) return { meta: { changes: 0 } };
            const id = nextId++;
            rows.set(id, {
              id, project_id: projectId, character_id: characterId,
              content_id: contentId, agent_role: agentRole, task_type: taskType,
              input_data: inputData, output_data: null, status, priority,
              attempts: 0, error_message: null, created_at: "2026-12-19T00:00:00.000Z",
              started_at: null, completed_at: null, idempotency_scope: scope,
              idempotency_key: key, request_fingerprint: fingerprint
            });
            keys.set(composite, id);
            return { meta: { changes: 1, last_row_id: id } };
          }
          throw new Error("Unexpected write SQL: " + normalized);
        },
        async first() {
          if (normalized.includes("WHERE idempotency_scope = ?")) {
            const id = keys.get(values[0] + "\\u0000" + values[1]);
            return rows.get(id) ?? null;
          }
          if (normalized.includes("WHERE id = ?")) {
            return rows.get(values[0]) ?? null;
          }
          throw new Error("Unexpected SELECT SQL: " + normalized);
        }
      };
    }
  };
  return { db, rows };
}

const fixedCrypto = {
  subtle: {
    async digest(_algorithm, bytes) {
      // Deterministic test-only digest stub; production uses Web Crypto SHA-256.
      let hash = 2166136261;
      for (const byte of new Uint8Array(bytes)) {
        hash ^= byte;
        hash = Math.imul(hash, 16777619);
      }
      const output = new Uint8Array(32);
      for (let i = 0; i < output.length; i++) {
        hash = Math.imul(hash ^ i, 16777619);
        output[i] = hash >>> ((i % 4) * 8) & 255;
      }
      return output.buffer;
    }
  }
};

async function create(db, overrides = {}) {
  return createIdempotentAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "write_script",
    inputData: { topic: "A story", style: "cinematic" },
    idempotencyScope: "workflow-child-v1",
    idempotencyKey: "child:v1:42:screenplay:scriptwriter:write_script:1",
    cryptoProvider: fixedCrypto,
    ...overrides
  });
}

test("creates one task and stores its idempotency fingerprint", async () => {
  const { db, rows } = createDatabase();
  const result = await create(db);
  assert.equal(result.created, true);
  assert.equal(result.reused, false);
  assert.equal(result.task.status, "queued");
  assert.equal(rows.size, 1);
});

test("repeated identical request reuses the existing child task", async () => {
  const { db, rows } = createDatabase();
  const first = await create(db);
  const second = await create(db);
  assert.equal(first.task.id, second.task.id);
  assert.equal(second.created, false);
  assert.equal(second.reused, true);
  assert.equal(rows.size, 1);
});

test("same idempotency key with different immutable input is rejected", async () => {
  const { db, rows } = createDatabase();
  await create(db);
  await assert.rejects(
    () => create(db, { inputData: { topic: "Different story", style: "cinematic" } }),
    /Idempotency key conflict/
  );
  assert.equal(rows.size, 1);
});

test("different scopes do not collide", async () => {
  const { db, rows } = createDatabase();
  const first = await create(db);
  const second = await create(db, { idempotencyScope: "another-workflow" });
  assert.notEqual(first.task.id, second.task.id);
  assert.equal(rows.size, 2);
});

test("rejects invalid identity, task input and priority", async () => {
  const { db } = createDatabase();
  await assert.rejects(() => create(db, { idempotencyKey: "" }), /idempotencyKey is required/);
  await assert.rejects(() => create(db, { inputData: ["not", "an", "object"] }), /inputData must be a JSON object/);
  await assert.rejects(() => create(db, { priority: 11 }), /priority must be an integer/);
});

console.log("Agent Task Idempotency Store tests passed.");
