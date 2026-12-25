import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanAgentTaskSqlWriters } from "../scripts/check-agent-task-sql-writers.mjs";

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-task-sql-guard-"));
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

test("detects direct INSERT, UPDATE, and DELETE statements against agent_tasks", () => {
  const root = fixture({
    "agents/writer.js": "db.prepare(\`INSERT INTO agent_tasks (status) VALUES ('queued')\`);\ndb.prepare(\"UPDATE agent_tasks SET status = 'processing'\");\ndb.prepare('DELETE FROM agent_tasks WHERE id = ?');"
  });
  const result = scanAgentTaskSqlWriters({ sourceRoot: root, approvedWriters: { "agents/writer.js": "fixture" } });
  assert.equal(result.findings.length, 3);
  assert.deepEqual(result.unapprovedWriters, []);
  assert.deepEqual(result.missingApprovedWriters, []);
});

test("detects SQL split across adjacent JavaScript string literals", () => {
  const root = fixture({
    "agents/writer.js": "db.prepare(\"UPDATE \" + \"agent_tasks SET status = 'failed'\");"
  });
  const result = scanAgentTaskSqlWriters({ sourceRoot: root, approvedWriters: { "agents/writer.js": "fixture" } });
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].table, "agent_tasks");
});

test("ignores read-only queries and SQL-looking comments", () => {
  const root = fixture({
    "agents/reader.js": "// UPDATE agent_tasks SET status = 'failed'\nconst sql = \"SELECT * FROM agent_tasks\";\ndb.prepare(sql);"
  });
  const result = scanAgentTaskSqlWriters({ sourceRoot: root, approvedWriters: {} });
  assert.equal(result.findings.length, 0);
  assert.deepEqual(result.unapprovedWriters, []);
});

test("fails closed for an unapproved writer", () => {
  const root = fixture({ "agents/new-writer.js": "db.prepare(\"UPDATE agent_tasks SET status = 'completed'\");" });
  const result = scanAgentTaskSqlWriters({ sourceRoot: root, approvedWriters: {} });
  assert.deepEqual(result.unapprovedWriters, ["agents/new-writer.js"]);
});

test("flags dynamic SQL write targets for manual review", () => {
  const root = fixture({ "agents/dynamic-writer.js": "db.prepare(\`UPDATE \${tableName} SET status = ?\`);" });
  const result = scanAgentTaskSqlWriters({ sourceRoot: root, approvedWriters: {} });
  assert.equal(result.dynamicSql.length, 1);
});

test("fails if a reviewed writer disappears from the inventory", () => {
  const root = fixture({ "agents/reader.js": "db.prepare(\"SELECT * FROM agent_tasks\");" });
  const result = scanAgentTaskSqlWriters({ sourceRoot: root, approvedWriters: { "agents/expected-writer.js": "fixture" } });
  assert.deepEqual(result.missingApprovedWriters, ["agents/expected-writer.js"]);
});
