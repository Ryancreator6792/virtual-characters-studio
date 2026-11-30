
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
