
import { selectProvider } from "./model-router.js";
import { createAIRequest } from "./ai-contract.js";
import { executeAIRequest } from "./adapter-executor.js";

import {
  logAIUsage,
  logAIUsageFailure
} from "./usage-logger.js";

import {
  reserveAIBudget,
  completeAIBudgetReservation,
  releaseAIBudgetReservation
} from "./budget-manager.js";

import {
  listAIBudgets
} from "./budget-config.js";


function createRequestKey() {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.randomUUID !== "function"
  ) {
    throw new Error(
      "Secure request ID generation is unavailable"
    );
  }

  return crypto.randomUUID();
}


function isApplicableBudget(
  budget,
  projectId,
  characterId
) {
  if (budget.scope_type === "global") {
    return true;
  }

  if (
    budget.scope_type === "project" &&
    projectId !== null &&
    Number(budget.scope_id) === Number(projectId)
  ) {
    return true;
  }

  if (
    budget.scope_type === "character" &&
    characterId !== null &&
    Number(budget.scope_id) === Number(characterId)
  ) {
    return true;
  }

  return false;
}


async function releaseReservationSafely({
  db,
  requestKey
}) {
  try {
    return await releaseAIBudgetReservation({
      db,
      requestKey
    });
  } catch (error) {
    return {
      released: 0,
      error: error instanceof Error
        ? error.message
        : String(error)
    };
  }
}


export async function generateWithAI(
  {
    provider,
    model = null,
    task,
    input,
    options = {}
  },
  context = {}
) {
  const selectedProvider = selectProvider(provider);

  const {
    maxCostUsd = null,
    ...aiOptions
  } = options;

  const request = createAIRequest({
    task,
    provider: selectedProvider.id,
    model,
    input,
    options: aiOptions
  });

  const db = context?.env?.DB;

  const taskId = context?.taskId ?? null;
  const projectId = context?.projectId ?? null;
  const characterId = context?.characterId ?? null;

  let reservation = null;
  let requestKey = null;

  // -----------------------------------
  // STEP 1: Check applicable budgets
  // -----------------------------------

  if (db) {
    const activeBudgets = await listAIBudgets({
      db,
      enabledOnly: true
    });

    const applicableBudgets = activeBudgets.filter(
      (budget) => isApplicableBudget(
        budget,
        projectId,
        characterId
      )
    );

    if (applicableBudgets.length > 0) {
      const estimatedCost =
        context?.maxCostUsd ??
        maxCostUsd;

      if (
        estimatedCost === null ||
        estimatedCost === undefined
      ) {
        throw new Error(
          "AI request blocked: maxCostUsd is required when an applicable budget is active"
        );
      }

      requestKey =
        context?.requestKey ??
        createRequestKey();

      reservation = await reserveAIBudget({
        db,
        requestKey,
        estimatedCostUsd: estimatedCost,
        taskId,
        projectId,
        characterId
      });

      if (!reservation.allowed) {
        throw new Error(
          `AI request blocked by budget manager: ${reservation.reason}`
        );
      }
    }
  }

  // -----------------------------------
  // STEP 2: Execute AI request
  // -----------------------------------

  let result;

  try {
    if (context.forceFailure === true) {
      throw new Error(
        "Simulated AI failure for logging test."
      );
    }

    result = await executeAIRequest(
      request,
      context
    );

  } catch (error) {
    const failureRecord = await logAIUsageFailure({
      db,
      provider: selectedProvider.id,
      model: model ?? "unknown",
      error,
      taskId,
      projectId,
      characterId
    }).catch((loggingError) => ({
      saved: false,
      error: loggingError instanceof Error
        ? loggingError.message
        : String(loggingError)
    }));

    let budgetRelease = null;

    if (reservation?.reserved) {
      budgetRelease = await releaseReservationSafely({
        db,
        requestKey
      });
    }

    throw new Error(
      `AI execution failed: ${
        error instanceof Error
          ? error.message
          : String(error)
      }. Usage log: ${
        failureRecord.saved
          ? "saved"
          : "not saved"
      }. Budget reservation: ${
        budgetRelease
          ? budgetRelease.released > 0
            ? "released"
            : "release pending"
          : "not applicable"
      }`
    );
  }

  // -----------------------------------
  // STEP 3: Save actual AI usage
  // -----------------------------------

  let usageRecord;

  try {
    usageRecord = await logAIUsage({
      db,
      result,
      taskId,
      projectId,
      characterId
    });
  } catch (error) {
    usageRecord = {
      saved: false,
      error: error instanceof Error
        ? error.message
        : String(error)
    };
  }

  // -----------------------------------
  // STEP 4: Settle budget reservation
  // -----------------------------------

  let budgetRecord = {
    enforced: false,
    reason: "no_active_budget"
  };

  if (reservation?.reserved) {
    const actualCost = usageRecord?.estimated_cost_usd;

    if (
      typeof actualCost === "number" &&
      Number.isFinite(actualCost) &&
      actualCost >= 0
    ) {
      try {
        const settlement =
          await completeAIBudgetReservation({
            db,
            requestKey,
            actualCostUsd: actualCost
          });

        budgetRecord = {
          enforced: true,
          settled: settlement.updated > 0,
          requestKey,
          reservedAmountUsd:
            reservation.reservedAmountUsd,
          actualCostUsd: actualCost,
          exceededReservation:
            actualCost > reservation.reservedAmountUsd,
          settlement
        };

      } catch (error) {
        budgetRecord = {
          enforced: true,
          settled: false,
          requestKey,
          reservedAmountUsd:
            reservation.reservedAmountUsd,
          actualCostUsd: actualCost,
          reason: "settlement_failed",
          error: error instanceof Error
            ? error.message
            : String(error)
        };
      }

    } else {
      // Keep the reservation until the actual
      // provider cost can be determined.

      budgetRecord = {
        enforced: true,
        settled: false,
        requestKey,
        reservedAmountUsd:
          reservation.reservedAmountUsd,
        reason: "actual_cost_unavailable"
      };
    }
  }

  // -----------------------------------
  // STEP 5: Return complete result
  // -----------------------------------

  return {
    ...result,
    usage_record: usageRecord,
    budget_record: budgetRecord
  };
}
