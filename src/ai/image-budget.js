
import {
  reserveAIBudget,
  completeAIBudgetReservation,
  releaseAIBudgetReservation
} from "./budget-manager.js";

function validateDatabase(db) {
  if (
    !db ||
    typeof db.prepare !== "function" ||
    typeof db.batch !== "function"
  ) {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function positiveInteger(value, fieldName) {
  const number = Number(value);

  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }

  return number;
}

function getImageCostCeiling(env) {
  const raw = env?.IMAGE_MAX_COST_USD;

  if (
    raw === null ||
    raw === undefined ||
    String(raw).trim() === ""
  ) {
    throw new Error(
      "Image processing blocked: IMAGE_MAX_COST_USD is not configured."
    );
  }

  const amount = Number(raw);

  if (
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    throw new Error(
      "IMAGE_MAX_COST_USD must be a positive USD amount."
    );
  }

  return Number(amount.toFixed(10));
}

function createImageRequestKey(jobId, attempt) {
  return `image-job-${jobId}-attempt-${attempt}`;
}

async function inspectReusableReservation({
  db,
  requestKey,
  estimatedCostUsd,
  projectId,
  characterId
}) {
  const reservationResult = await db.prepare(`
    SELECT
      r.budget_id,
      r.project_id,
      r.character_id,
      r.reserved_amount_usd,
      r.status,
      b.enabled
    FROM ai_budget_reservations r
    INNER JOIN ai_budgets b
      ON b.id = r.budget_id
    WHERE r.request_key = ?
    ORDER BY r.budget_id
  `).bind(requestKey).all();

  const rows = reservationResult.results ?? [];

  if (rows.length === 0) {
    return null;
  }

  const activeBudgetResult = await db.prepare(`
    SELECT id
    FROM ai_budgets
    WHERE enabled = 1
      AND (
        (scope_type = 'global' AND scope_id = 0)
        OR (
          ? IS NOT NULL
          AND scope_type = 'project'
          AND scope_id = ?
        )
        OR (
          ? IS NOT NULL
          AND scope_type = 'character'
          AND scope_id = ?
        )
      )
    ORDER BY id
  `).bind(
    projectId,
    projectId,
    characterId,
    characterId
  ).all();

  const expectedBudgetIds = (activeBudgetResult.results ?? [])
    .map(row => Number(row.id))
    .sort((a, b) => a - b);

  const existingBudgetIds = rows
    .map(row => Number(row.budget_id))
    .sort((a, b) => a - b);

  if (
    expectedBudgetIds.length === 0 ||
    expectedBudgetIds.length !== existingBudgetIds.length ||
    expectedBudgetIds.some((id, index) => id !== existingBudgetIds[index])
  ) {
    return null;
  }

  const allRowsAreReusable = rows.every(row =>
    row.status === "reserved" &&
    Number(row.enabled) === 1 &&
    Number(row.project_id) === projectId &&
    Number(row.character_id) === characterId &&
    Number(row.reserved_amount_usd) === estimatedCostUsd
  );

  if (!allRowsAreReusable) {
    return null;
  }

  return {
    budgetsReserved: rows.length
  };
}

export async function reserveImageJobBudget({
  env,
  job,
  attempt
}) {
  validateDatabase(env?.DB);

  if (!job || typeof job !== "object") {
    throw new Error("A valid image job is required.");
  }

  const jobId = positiveInteger(job.id, "job.id");

  const characterId = positiveInteger(
    job.characterId,
    "job.characterId"
  );

  const safeAttempt = positiveInteger(
    attempt,
    "attempt"
  );

  const estimatedCostUsd = getImageCostCeiling(env);

  // Resolve the project belonging to this character.
  // This ensures global, project and character budgets
  // are all included in the same reservation.
  const character = await env.DB.prepare(`
    SELECT
      id,
      project_id
    FROM characters
    WHERE id = ?
    LIMIT 1
  `).bind(characterId).first();

  if (!character) {
    throw new Error(
      "Image processing blocked: character not found."
    );
  }

  const projectId = positiveInteger(
    character.project_id,
    "character.project_id"
  );

  const requestKey = createImageRequestKey(
    jobId,
    safeAttempt
  );

  const reservation = await reserveAIBudget({
    db: env.DB,
    requestKey,
    estimatedCostUsd,
    projectId,
    characterId
  });

  if (!reservation.allowed || !reservation.reserved) {
    if (reservation.reason === "duplicate_request_key") {
      // Recover a reservation if the Worker stopped after reserving
      // the budget but before claiming the queued image job.
      // Reuse is allowed only when every currently applicable budget
      // still has one matching, active reservation.
      let reusableReservation = null;

      try {
        reusableReservation = await inspectReusableReservation({
          db: env.DB,
          requestKey,
          estimatedCostUsd,
          projectId,
          characterId
        });
      } catch {
        // Fail closed. An unverifiable reservation must never
        // authorize a provider request.
      }

      if (reusableReservation) {
        return {
          allowed: true,
          reserved: true,
          reused: true,
          requestKey,
          projectId,
          characterId,
          estimatedCostUsd,
          reservedAmountUsd: estimatedCostUsd,
          budgetsReserved: reusableReservation.budgetsReserved
        };
      }
    }

    return {
      allowed: false,
      reserved: false,
      reason: reservation.reason || "budget_reservation_failed",
      requestKey,
      projectId,
      characterId
    };
  }

  return {
    allowed: true,
    reserved: true,
    reused: false,
    requestKey,
    projectId,
    characterId,
    estimatedCostUsd,
    reservedAmountUsd: reservation.reservedAmountUsd,
    budgetsReserved: reservation.budgetsReserved
  };
}

export async function settleImageJobBudget({
  db,
  requestKey,
  reservedAmountUsd
}) {
  validateDatabase(db);

  if (
    typeof reservedAmountUsd !== "number" ||
    !Number.isFinite(reservedAmountUsd) ||
    reservedAmountUsd <= 0
  ) {
    throw new Error("A valid reserved image cost is required.");
  }

  // Until verified provider billing usage is available,
  // book the full approved ceiling as a conservative estimate.
  return completeAIBudgetReservation({
    db,
    requestKey,
    actualCostUsd: reservedAmountUsd
  });
}

export async function releaseImageJobBudget({
  db,
  requestKey
}) {
  validateDatabase(db);

  return releaseAIBudgetReservation({
    db,
    requestKey
  });
}
