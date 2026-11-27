
import { listProviders } from "./ai/provider-registry.js";
import {
  registerAdapter,
  hasAdapter
} from "./ai/adapter-registry.js";
import { mockAdapter } from "./ai/adapters/mock-adapter.js";
import { cloudflareAdapter } from "./ai/adapters/cloudflare-adapter.js";
import { generateWithAI } from "./ai/ai-service.js";

import {
  setAIBudget,
  disableAIBudget
} from "./ai/budget-config.js";

import {
  reserveAIBudget,
  completeAIBudgetReservation,
  releaseAIBudgetReservation
} from "./ai/budget-manager.js";

import {
  getAIBudgetReport
} from "./ai/budget-report.js";

if (!hasAdapter("mock")) {
  registerAdapter("mock", mockAdapter);
}

if (!hasAdapter("cloudflare")) {
  registerAdapter("cloudflare", cloudflareAdapter);
}

const TEST_PROJECT_ID = 2147483000;

const budgetTestPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Virtual Characters Studio - Budget Test</title>
<style>
body {
  font-family: Arial, sans-serif;
  background: #101827;
  color: white;
  padding: 24px;
  max-width: 600px;
  margin: auto;
}
input, button {
  box-sizing: border-box;
  width: 100%;
  padding: 14px;
  margin: 10px 0;
  border-radius: 8px;
  font-size: 16px;
}
input { border: 1px solid #64748b; }
button {
  background: #2563eb;
  color: white;
  border: 0;
  font-weight: bold;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #1e293b;
  padding: 14px;
  border-radius: 8px;
}
</style>
</head>
<body>
<h2>AI Budget System Test</h2>
<p>Enter your secret token to run the budget tests.</p>
<input id="token" type="password" placeholder="BUDGET_TEST_TOKEN">
<button id="run">Run Budget Test</button>
<pre id="result">Waiting...</pre>
<script>
document.getElementById("run").addEventListener("click", async () => {
  const token = document.getElementById("token").value;
  const output = document.getElementById("result");

  if (!token) {
    output.textContent = "Please enter your secret token.";
    return;
  }

  output.textContent = "Running tests...";

  try {
    const response = await fetch("/api/internal/budget-test", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + token
      }
    });

    const data = await response.json();
    output.textContent = JSON.stringify(data, null, 2);
  } catch (error) {
    output.textContent = "Request failed: " + error.message;
  }

  document.getElementById("token").value = "";
});
</script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return Response.json({
        name: "Virtual Characters Studio",
        status: "online",
        message: "AI Studio foundation is ready.",
        version: "0.1.0"
      });
    }

    if (url.pathname === "/health") {
      return Response.json({
        status: "healthy",
        timestamp: new Date().toISOString()
      });
    }

    if (url.pathname === "/api/db-check") {
      const result = await env.DB
        .prepare("SELECT COUNT(*) AS total FROM projects")
        .first();

      return Response.json({
        database: "connected",
        projects_count: result.total
      });
    }

    if (url.pathname === "/api/ai/providers") {
      const providers = listProviders();

      return Response.json({
        providers,
        total: providers.length
      });
    }

    if (url.pathname === "/api/ai/mock-test") {
      try {
        const result = await generateWithAI({
          provider: "mock",
          task: "system_test",
          input: {
            message: "Test the complete AI execution pipeline."
          }
        }, { env });

        return Response.json({
          test: "successful",
          result
        });
      } catch (error) {
        return Response.json(
          {
            test: "failed",
            error: error.message
          },
          { status: 500 }
        );
      }
    }

    if (url.pathname === "/api/ai/failure-test") {
      try {
        await generateWithAI({
          provider: "mock",
          task: "failure_test",
          input: {
            message: "Test AI failure logging."
          }
        }, {
          env,
          forceFailure: true
        });

        return Response.json({
          test: "failed",
          message: "Expected failure was not triggered."
        });
      } catch (error) {
        return Response.json(
          {
            test: "successful",
            failure_simulated: true,
            error: error.message
          },
          { status: 500 }
        );
      }
    }

    if (url.pathname === "/api/ai/cloudflare-test") {
      try {
        const result = await generateWithAI({
          provider: "cloudflare",
          task: "system_test",
          input: {
            message: "Reply with: Virtual Characters Studio AI is working."
          }
        }, { env });

        return Response.json({
          test: "successful",
          result
        });
      } catch (error) {
        return Response.json(
          {
            test: "failed",
            error: error.message
          },
          { status: 500 }
        );
      }
    }

    if (url.pathname === "/budget-test") {
      return new Response(budgetTestPage, {
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/api/internal/budget-test") {
      if (request.method !== "POST") {
        return Response.json(
          { error: "Method not allowed" },
          { status: 405 }
        );
      }

      const expectedToken = env.BUDGET_TEST_TOKEN;
      const authorization = request.headers.get("Authorization") || "";

      if (
        typeof expectedToken !== "string" ||
        expectedToken.length < 16 ||
        authorization !== `Bearer ${expectedToken}`
      ) {
        return Response.json(
          { error: "Unauthorized" },
          { status: 401 }
        );
      }

      const db = env.DB;

      try {
        await setAIBudget({
          db,
          scopeType: "project",
          scopeId: TEST_PROJECT_ID,
          dailyLimitUsd: 1,
          monthlyLimitUsd: 10,
          enabled: true
        });

        const firstKey = crypto.randomUUID();

        const firstReservation = await reserveAIBudget({
          db,
          requestKey: firstKey,
          estimatedCostUsd: 0.25,
          projectId: TEST_PROJECT_ID
        });

        if (!firstReservation.allowed || !firstReservation.reserved) {
          throw new Error(
            "First reservation failed: " +
            JSON.stringify(firstReservation)
          );
        }

        const reportAfterReservation = await getAIBudgetReport({
          db,
          scopeType: "project",
          scopeId: TEST_PROJECT_ID
        });

        const completion = await completeAIBudgetReservation({
          db,
          requestKey: firstKey,
          actualCostUsd: 0.10
        });

        if (!completion.settled) {
          throw new Error("Budget settlement failed.");
        }

        const reportAfterCompletion = await getAIBudgetReport({
          db,
          scopeType: "project",
          scopeId: TEST_PROJECT_ID
        });

        const secondKey = crypto.randomUUID();

        const secondReservation = await reserveAIBudget({
          db,
          requestKey: secondKey,
          estimatedCostUsd: 0.20,
          projectId: TEST_PROJECT_ID
        });

        if (!secondReservation.allowed || !secondReservation.reserved) {
          throw new Error(
            "Second reservation failed: " +
            JSON.stringify(secondReservation)
          );
        }

        const release = await releaseAIBudgetReservation({
          db,
          requestKey: secondKey
        });

        if (!release.success) {
          throw new Error("Reservation release failed.");
        }

        const finalReport = await getAIBudgetReport({
          db,
          scopeType: "project",
          scopeId: TEST_PROJECT_ID
        });

        await disableAIBudget({
          db,
          scopeType: "project",
          scopeId: TEST_PROJECT_ID
        });

        return Response.json({
          test: "successful",
          message: "All budget tests passed.",
          test_project_id: TEST_PROJECT_ID,
          steps: {
            reservation: {
              passed: true,
              reserved_usd: 0.25,
              report: reportAfterReservation.budgets
            },
            completion: {
              passed: true,
              actual_cost_usd: 0.10,
              report: reportAfterCompletion.budgets
            },
            release: {
              passed: true,
              released_usd: 0.20,
              report: finalReport.budgets
            }
          },
          test_budget_disabled: true
        });
      } catch (error) {
        let cleanup = null;

        try {
          cleanup = await disableAIBudget({
            db,
            scopeType: "project",
            scopeId: TEST_PROJECT_ID
          });
        } catch (cleanupError) {
          cleanup = {
            error: cleanupError instanceof Error
              ? cleanupError.message
              : String(cleanupError)
          };
        }

        return Response.json(
          {
            test: "failed",
            error: error instanceof Error
              ? error.message
              : String(error),
            test_budget_cleanup: cleanup
          },
          { status: 500 }
        );
      }
    }

    return Response.json(
      { error: "Not found" },
      { status: 404 }
    );
  }
};
