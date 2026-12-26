
import {
  selectProvider,
  selectModelForProvider
} from "./model-router.js";
import { createAIRequest } from "./ai-contract.js";
import { executeAIRequest } from "./adapter-executor.js";
import { isProviderNotAppliedError } from "./provider-outcome.js";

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

function errorMessage(error) {
  return error instanceof Error
    ? error.message
    : String(error);
}

async function releaseReservationSafely({
  db,
  requestKey,
  expectedReservations
}) {
  try {
    const result = await releaseAIBudgetReservation({
      db,
      requestKey
    });

    const released = Number(result?.released ?? 0);

    if (
      !Number.isInteger(released) ||
      released !== expectedReservations
    ) {
      return {
        released,
        success: false,
        error:
          `Expected ${expectedReservations} released reservations, ` +
          `but received ${released}`
      };
    }

    return {
      released,
      success: true
    };
  } catch (error) {
    return {
      released: 0,
      success: false,
      error: errorMessage(error)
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
  const selectedModel = selectModelForProvider({
    provider: selectedProvider.id,
    model,
    requiredCapabilities: ["text-generation"]
  });

  const {
    maxCostUsd = null,
    ...aiOptions
  } = options;

  const request = createAIRequest({
    task,
    provider: selectedProvider.id,
    model: selectedModel.id,
    input,
    options: aiOptions
  });

  const db = context?.env?.DB;

  if (
    !db ||
    typeof db.prepare !== "function"
  ) {
    throw new Error(
      "AI request blocked: D1 database binding is required"
    );
  }

  const taskId = context?.taskId ?? null;
  const projectId = context?.projectId ?? null;
  const characterId = context?.characterId ?? null;

  // STEP 1: Check applicable budgets.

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

  if (applicableBudgets.length === 0) {
    throw new Error(
      "AI request blocked: no active applicable AI budget is configured"
    );
  }

  const estimatedCost =
    context?.maxCostUsd ??
    maxCostUsd;

  if (
    estimatedCost === null ||
    estimatedCost === undefined
  ) {
    throw new Error(
      "AI request blocked: maxCostUsd is required"
    );
  }

  const requestKey =
    context?.requestKey ??
    createRequestKey();

  const reservation = await reserveAIBudget({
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

  if (
    !Number.isInteger(reservation.budgetsReserved) ||
    reservation.budgetsReserved < 1
  ) {
    throw new Error(
      "AI request blocked: invalid budget reservation count"
    );
  }

  // STEP 2: Execute AI only after budget reservation.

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
      model: selectedModel.id,
      error,
      taskId,
      projectId,
      characterId
    }).catch((loggingError) => ({
      saved: false,
      error: errorMessage(loggingError)
    }));

    // A provider exception or invalid response does not prove that the
    // external operation was not applied. Release only when a trusted
    // adapter explicitly classifies the failure as not_applied, or when
    // the local test-only failure path proves no adapter was invoked.
    const definitelyNotApplied =
      context.forceFailure === true ||
      isProviderNotAppliedError(error);

    const budgetRelease = definitelyNotApplied
      ? await releaseReservationSafely({
          db,
          requestKey,
          expectedReservations: reservation.budgetsReserved
        })
      : {
          success: false,
          released: 0,
          error: "provider_outcome_ambiguous"
        };

    const budgetDisposition = !definitelyNotApplied
      ? "retained for reconciliation"
      : budgetRelease.success
        ? "released"
        : "release pending";

    throw new Error(
      `AI execution failed: ${errorMessage(error)}. ` +
      `Usage log: ${failureRecord.saved ? "saved" : "not saved"}. ` +
      `Budget reservation: ${budgetDisposition}. ` +
      `Provider outcome: ${definitelyNotApplied ? "not_applied" : "unknown"}`
    );
  }

  // STEP 3: Save actual usage.
  // Never return success when usage cannot be recorded.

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
    throw new Error(
      `AI result blocked: usage logging failed. ` +
      `Budget reservation remains active. ${errorMessage(error)}`
    );
  }

  if (
    !usageRecord ||
    usageRecord.saved !== true
  ) {
    throw new Error(
      "AI result blocked: usage record was not saved. " +
      "Budget reservation remains active."
    );
  }

  const actualCost = usageRecord.estimated_cost_usd;

  if (
    typeof actualCost !== "number" ||
    !Number.isFinite(actualCost) ||
    actualCost < 0
  ) {
    throw new Error(
      "AI result blocked: actual cost is unavailable. " +
      "Budget reservation remains active."
    );
  }

  // STEP 4: Settle every reservation for this request.
  // Keep reservations active if settlement fails.

  let settlement;

  try {
    settlement = await completeAIBudgetReservation({
      db,
      requestKey,
      actualCostUsd: actualCost
    });
  } catch (error) {
    throw new Error(
      `AI result blocked: budget settlement failed. ` +
      `Reservation remains active. ${errorMessage(error)}`
    );
  }

  const expectedSettlements = reservation.budgetsReserved;

  if (
    !settlement ||
    settlement.settled !== true ||
    !Number.isInteger(settlement.updated) ||
    settlement.updated !== expectedSettlements
  ) {
    throw new Error(
      "AI result blocked: budget reservation settlement count mismatch. " +
      "Manual review is required."
    );
  }

  // STEP 5: Reject requests that exceeded their reservation.
  // The actual cost has already been recorded in the budget ledger.

  if (actualCost > reservation.reservedAmountUsd) {
    throw new Error(
      "AI result blocked: actual cost exceeded the reserved amount. " +
      "Actual cost was recorded; budget review is required."
    );
  }

  // STEP 6: Return success only after all checks pass.

  return {
    ...result,
    usage_record: usageRecord,
    budget_record: {
      enforced: true,
      settled: true,
      requestKey,
      reservedAmountUsd: reservation.reservedAmountUsd,
      actualCostUsd: actualCost,
      exceededReservation: false,
      expectedSettlements,
      settlement
    }
  };
}
