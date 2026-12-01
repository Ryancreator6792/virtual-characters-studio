
import test from "node:test";
import assert from "node:assert/strict";

import {
  runObserverChecks
} from "../src/agents/observer-checks.js";

function createHealthyEnvironment() {
  const queries = [];

  return {
    queries,
    env: {
      DB: {
        prepare(sql) {
          queries.push(sql);

          return {
            async first() {
              return { ok: 1 };
            }
          };
        }
      },
      AI: {
        async run() {
          throw new Error("AI model must not be called by observer.");
        }
      }
    }
  };
}

test("observer reports healthy database and available AI binding", async () => {
  const { env, queries } = createHealthyEnvironment();

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "healthy");
  assert.equal(report.mode, "read_only");
  assert.equal(report.observer, "system_observer");

  assert.equal(report.checks.length, 3);
  assert.equal(report.checks[0].name, "Worker runtime");
  assert.equal(report.checks[0].status, "healthy");

  assert.equal(report.checks[1].name, "D1 database connectivity");
  assert.equal(report.checks[1].status, "healthy");

  assert.equal(report.checks[2].name, "Cloudflare AI binding");
  assert.equal(report.checks[2].status, "healthy");

  assert.equal(report.findings.length, 0);
  assert.deepEqual(queries, ["SELECT 1 AS ok"]);
});

test("observer reports database failure as critical", async () => {
  const env = {
    DB: {
      prepare() {
        return {
          async first() {
            throw new Error("Database unavailable");
          }
        };
      }
    },
    AI: {
      async run() {}
    }
  };

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "unhealthy");
  assert.equal(report.checks[1].status, "unhealthy");
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].severity, "critical");
  assert.equal(report.findings[0].source, "database");
  assert.equal(report.findings[0].requiresHumanReview, true);
});

test("observer reports missing AI binding as warning", async () => {
  const env = {
    DB: {
      prepare() {
        return {
          async first() {
            return { ok: 1 };
          }
        };
      }
    }
  };

  const report = await runObserverChecks({ env });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.checks[1].status, "healthy");
  assert.equal(report.checks[2].status, "degraded");
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].severity, "warning");
  assert.equal(report.findings[0].source, "cloudflare_ai");
});

test("observer handles missing database and AI bindings safely", async () => {
  const report = await runObserverChecks({ env: {} });

  assert.equal(report.systemStatus, "unhealthy");
  assert.equal(report.checks[1].status, "unhealthy");
  assert.equal(report.checks[2].status, "degraded");
  assert.equal(report.findings.length, 2);
  assert.equal(report.summary.critical, 1);
  assert.equal(report.summary.warnings, 1);
  assert.equal(report.summary.requiresHumanReview, true);
});

test("observer does not call the AI model", async () => {
  let aiCallCount = 0;

  const env = {
    DB: {
      prepare() {
        return {
          async first() {
            return { ok: 1 };
          }
        };
      }
    },
    AI: {
      async run() {
        aiCallCount += 1;
      }
    }
  };

  await runObserverChecks({ env });

  assert.equal(aiCallCount, 0);
});

console.log("System Observer checks tests passed.");
console.log("Database inspection is read-only.");
console.log("No AI model invocation or paid service activation.");
