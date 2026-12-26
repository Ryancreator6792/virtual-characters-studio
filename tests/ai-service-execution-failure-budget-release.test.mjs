
import test from "node:test";
import assert from "node:assert/strict";

import { generateWithAI } from "../src/ai/ai-service.js";
import { ProviderNotAppliedError } from "../src/ai/provider-outcome.js";

import {
  registerAdapter,
  removeAdapter
} from "../src/ai/adapter-registry.js";

const mockAdapter = {
  async generate() {
    throw new Error(
      "The mock adapter should not execute in this test"
    );
  }
};

const cloudflareContractAdapter = {
  async generate(request) {
    if (request.task === "provider_identity_mismatch") {
      return {
        provider: "mock",
        model: "mock-model-v1",
        output: { text: "must not be attributed to mock" },
        usage: { neurons: 0 },
        status: "completed"
      };
    }

    if (request.task === "model_identity_mismatch") {
      return {
        provider: "cloudflare",
        model: "mock-model-v1",
        output: { text: "wrong model identity" },
        usage: { neurons: 0 },
        status: "completed"
      };
    }

    if (request.task === "missing_model_identifier") {
      return {
        provider: "cloudflare",
        model: " ",
        output: { text: "missing model" },
        usage: { neurons: 0 },
        status: "completed"
      };
    }

    if (request.task === "non_completed_adapter_status") {
      return {
        provider: "cloudflare",
        model: "@cf/zai-org/glm-4.7-flash",
        output: { text: "not a completed response" },
        usage: { neurons: 0 },
        status: "failed"
      };
    }

    if (request.task === "authoritative_not_applied") {
      throw new ProviderNotAppliedError("Provider rejected the request before acceptance");
    }

    if (request.task === "spoofed_not_applied_marker") {
      const error = new Error("Untrusted provider error with a spoofed marker");
      error.providerOutcome = "not_applied";
      throw error;
    }

    if (request.task === "ambiguous_provider_failure") {
      throw new Error("Connection closed after request transmission");
    }

    throw new Error("Unexpected Cloudflare contract test task");
  }
};

registerAdapter("mock", mockAdapter);
registerAdapter("cloudflare", cloudflareContractAdapter);

function createDatabase({
  failUsageLog = false,
  failBudgetRelease = false,
  releaseChanges = 2
} = {}) {
  const calls = [];

  const budgets = [
    {
      id: 1,
      scope_type: "global",
      scope_id: 0,
      enabled: 1
    },
    {
      id: 2,
      scope_type: "project",
      scope_id: 10,
      enabled: 1
    }
  ];

  const db = {
    calls,

    prepare(sql) {
      const statement = {
        sql,
        values: [],

        bind(...values) {
          this.values = values;
          return this;
        },

        async first() {
          calls.push({
            type: "first",
            sql,
            values: this.values
          });

          return null;
        },

        async all() {
          calls.push({
            type: "all",
            sql,
            values: this.values
          });

          return {
            results: budgets
          };
        },

        async run() {
          const call = {
            type: "run",
            sql,
            values: this.values
          };

          calls.push(call);

          if (
            failUsageLog &&
            sql.includes("INSERT INTO ai_usage")
          ) {
            throw new Error(
              "Simulated usage logging failure"
            );
          }

          if (
            failBudgetRelease &&
            sql.includes("UPDATE ai_budget_reservations") &&
            sql.includes("status = 'released'")
          ) {
            throw new Error(
              "Simulated budget release failure"
            );
          }

          let result = {
            meta: {
              changes: 0
            }
          };

          if (sql.includes("INSERT INTO ai_usage")) {
            result = {
              meta: {
                changes: 1,
                last_row_id: 202
              }
            };
          }

          if (
            sql.includes("UPDATE ai_budget_reservations") &&
            sql.includes("status = 'released'")
          ) {
            result = {
              meta: {
                changes: releaseChanges
              }
            };
          }

          call.result = result;

          return result;
        }
      };

      return statement;
    },

    async batch(statements) {
      calls.push({
        type: "batch",
        count: statements.length
      });

      return statements.map(() => ({
        meta: {
          changes: 1
        }
      }));
    }
  };

  return db;
}

function createRequest(db) {
  return generateWithAI(
    {
      provider: "mock",
      model: "mock-model-v1",
      task: "execution_failure_test",
      input: {
        prompt: "Test simulated execution failure"
      },
      options: {
        maxCostUsd: 0.05
      }
    },
    {
      env: {
        DB: db
      },
      projectId: 10,
      forceFailure: true
    }
  );
}

function findReleaseCall(db) {
  return db.calls.find(
    call =>
      call.type === "run" &&
      call.sql.includes("status = 'released'")
  );
}

test(
  "logs AI execution failure and releases all budget reservations",
  async () => {
    const db = createDatabase();

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(error.message, /AI execution failed/);
        assert.match(error.message, /Usage log: saved/);
        assert.match(error.message, /Budget reservation: released/);
        return true;
      }
    );

    const reservationBatch = db.calls.find(
      call =>
        call.type === "batch" &&
        call.count === 2
    );

    assert.ok(reservationBatch);

    const failureLog = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(failureLog);
    assert.equal(failureLog.values[10], "failed");

    const releaseCall = findReleaseCall(db);

    assert.ok(releaseCall);
    assert.equal(releaseCall.result.meta.changes, 2);

    const completionCall = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("status = 'completed'")
    );

    assert.equal(completionCall, undefined);
  }
);

test(
  "releases budget reservations even when failure logging fails",
  async () => {
    const db = createDatabase({
      failUsageLog: true
    });

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(error.message, /AI execution failed/);
        assert.match(error.message, /Usage log: not saved/);
        assert.match(error.message, /Budget reservation: released/);
        return true;
      }
    );

    const failureLogAttempt = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(failureLogAttempt);

    const releaseCall = findReleaseCall(db);

    assert.ok(releaseCall);
    assert.equal(releaseCall.result.meta.changes, 2);
  }
);

test(
  "reports pending release when budget release itself fails",
  async () => {
    const db = createDatabase({
      failBudgetRelease: true
    });

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(error.message, /AI execution failed/);
        assert.match(error.message, /Simulated AI failure/);
        assert.match(error.message, /Usage log: saved/);
        assert.match(
          error.message,
          /Budget reservation: release pending/
        );
        return true;
      }
    );

    const failureLog = db.calls.find(
      call =>
        call.type === "run" &&
        call.sql.includes("INSERT INTO ai_usage")
    );

    assert.ok(failureLog);

    const releaseAttempt = findReleaseCall(db);

    assert.ok(releaseAttempt);
    assert.equal(releaseAttempt.result, undefined);
  }
);

test(
  "never reports full release when only one of two reservations is released",
  async () => {
    const db = createDatabase({
      releaseChanges: 1
    });

    await assert.rejects(
      () => createRequest(db),
      error => {
        assert.match(error.message, /AI execution failed/);
        assert.match(
          error.message,
          /Budget reservation: release pending/
        );

        assert.doesNotMatch(
          error.message,
          /Budget reservation: released/
        );

        return true;
      }
    );

    const releaseCall = findReleaseCall(db);

    assert.ok(releaseCall);
    assert.equal(
      releaseCall.result.meta.changes,
      1
    );
  }
);

function createCloudflareContractRequest(db, task) {
  return generateWithAI(
    {
      provider: "cloudflare",
      model: "@cf/zai-org/glm-4.7-flash",
      task,
      input: { prompt: "Validate adapter response contract" },
      options: { maxCostUsd: 0.05 }
    },
    {
      env: { DB: db },
      projectId: 10
    }
  );
}

for (const scenario of [
  {
    task: "provider_identity_mismatch",
    expected: /response provider does not match the selected provider/
  },
  {
    task: "missing_model_identifier",
    expected: /must include the resolved model identifier/
  },
  {
    task: "model_identity_mismatch",
    expected: /response model does not match the selected model/
  },
  {
    task: "non_completed_adapter_status",
    expected: /must have completed status/
  }
]) {
  test(
    `rejects ${scenario.task} and records failure against the selected provider`,
    async () => {
      const db = createDatabase();

      await assert.rejects(
        () => createCloudflareContractRequest(db, scenario.task),
        error => {
          assert.match(error.message, /AI execution failed/);
          assert.match(error.message, scenario.expected);
          assert.match(error.message, /Budget reservation: retained for reconciliation/);
          assert.match(error.message, /Provider outcome: unknown/);
          return true;
        }
      );

      const failureLog = db.calls.find(
        call =>
          call.type === "run" &&
          call.sql.includes("INSERT INTO ai_usage")
      );
      assert.ok(failureLog);
      assert.equal(failureLog.values[3], "cloudflare");
      assert.equal(failureLog.values[4], "@cf/zai-org/glm-4.7-flash");
      assert.equal(failureLog.values[10], "failed");

      const releaseCall = findReleaseCall(db);
      assert.equal(releaseCall, undefined);

      const successfulUsageSettlement = db.calls.find(
        call =>
          call.type === "run" &&
          call.sql.includes("status = 'completed'")
      );
      assert.equal(successfulUsageSettlement, undefined);
    }
  );
}



test(
  "retains all budget reservations when a provider failure has an ambiguous outcome",
  async () => {
    const db = createDatabase();

    await assert.rejects(
      () => createCloudflareContractRequest(db, "ambiguous_provider_failure"),
      error => {
        assert.match(error.message, /AI execution failed/);
        assert.match(error.message, /Budget reservation: retained for reconciliation/);
        assert.match(error.message, /Provider outcome: unknown/);
        return true;
      }
    );

    assert.equal(findReleaseCall(db), undefined);
    const failureLog = db.calls.find(
      call => call.type === "run" && call.sql.includes("INSERT INTO ai_usage")
    );
    assert.ok(failureLog);
    assert.equal(failureLog.values[10], "failed");
  }
);

test(
  "releases reservations only when the trusted adapter proves the request was not applied",
  async () => {
    const db = createDatabase();

    await assert.rejects(
      () => createCloudflareContractRequest(db, "authoritative_not_applied"),
      error => {
        assert.match(error.message, /Budget reservation: released/);
        assert.match(error.message, /Provider outcome: not_applied/);
        return true;
      }
    );

    const releaseCall = findReleaseCall(db);
    assert.ok(releaseCall);
    assert.equal(releaseCall.result.meta.changes, 2);
  }
);

test.after(() => {
  removeAdapter("mock");
  removeAdapter("cloudflare");
});

console.log(
  "AI execution failure budget release tests completed."
);


test(
  "does not trust a generic provider error that spoofs the not-applied marker",
  async () => {
    const db = createDatabase();
    await assert.rejects(
      () => createCloudflareContractRequest(db, "spoofed_not_applied_marker"),
      error => {
        assert.match(error.message, /Budget reservation: retained for reconciliation/);
        assert.match(error.message, /Provider outcome: unknown/);
        return true;
      }
    );
    assert.equal(findReleaseCall(db), undefined);
  }
);
