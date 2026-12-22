
const DEFAULT_OLDER_THAN_MINUTES = 30;
const MAX_OLDER_THAN_MINUTES = 10080;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const COST_MATCH_TOLERANCE_USD = 0.000001;

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function normalizeInteger(value, fieldName, min, max) {
  const number = Number(value);

  if (
    !Number.isSafeInteger(number) ||
    number < min ||
    number > max
  ) {
    throw new Error(
      `${fieldName} must be an integer between ${min} and ${max}.`
    );
  }

  return number;
}

function normalizeText(value, maxLength = 128) {
  return typeof value === "string"
    ? value.trim().slice(0, maxLength)
    : null;
}

function normalizeOptionalId(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const number = Number(value);

  return Number.isSafeInteger(number) && number > 0
    ? number
    : null;
}

function normalizeCount(value) {
  const number = Number(value ?? 0);

  return Number.isSafeInteger(number) && number >= 0
    ? number
    : 0;
}

function normalizeOptionalMoney(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) && number >= 0
    ? number
    : null;
}

function normalizeMoney(value) {
  const number = Number(value ?? 0);

  return Number.isFinite(number) && number >= 0
    ? number
    : 0;
}

function classifyReservation(taskStatus, taskId) {
  if (taskId === null) {
    return "manual_review_missing_task";
  }

  if (
    taskStatus === "queued" ||
    taskStatus === "processing"
  ) {
    return "active_task_do_not_release";
  }

  if (
    taskStatus === "completed" ||
    taskStatus === "failed"
  ) {
    return "terminal_task_review_required";
  }

  return "manual_review_unknown_task_status";
}

function reviewReservationEstimate({
  taskStatus,
  taskId,
  reservedAmountUsd,
  usageRecordCount,
  usageCostRecordCount,
  usageEstimatedCostUsd
}) {
  if (
    taskId === null ||
    (taskStatus !== "completed" && taskStatus !== "failed")
  ) {
    return {
      reservationEstimateStatus: "not_compared",
      reservationEstimateDifferenceUsd: null
    };
  }

  if (usageRecordCount === 0) {
    return {
      reservationEstimateStatus: "no_usage_records",
      reservationEstimateDifferenceUsd: null
    };
  }

  if (usageCostRecordCount === 0) {
    return {
      reservationEstimateStatus: "usage_cost_unavailable",
      reservationEstimateDifferenceUsd: null
    };
  }

  if (usageCostRecordCount < usageRecordCount) {
    return {
      reservationEstimateStatus: "usage_cost_incomplete",
      reservationEstimateDifferenceUsd: null
    };
  }

  const difference = Number(
    (reservedAmountUsd - usageEstimatedCostUsd).toFixed(10)
  );

  return {
    reservationEstimateStatus:
      Math.abs(difference) <= COST_MATCH_TOLERANCE_USD
        ? "reservation_matches_usage_estimate"
        : "reservation_differs_from_usage_estimate",
    reservationEstimateDifferenceUsd: difference
  };
}

export async function listStaleAIBudgetReservations({
  db,
  olderThanMinutes = DEFAULT_OLDER_THAN_MINUTES,
  limit = DEFAULT_LIMIT
} = {}) {
  validateDatabase(db);

  const safeOlderThanMinutes = normalizeInteger(
    olderThanMinutes,
    "olderThanMinutes",
    1,
    MAX_OLDER_THAN_MINUTES
  );

  const safeLimit = normalizeInteger(
    limit,
    "limit",
    1,
    MAX_LIMIT
  );

  const ageModifier = `-${safeOlderThanMinutes} minutes`;

  let result;

  try {
    result = await db.prepare(`
      SELECT
        r.id AS reservation_id,
        r.budget_id,
        r.request_key,
        r.task_id,
        r.project_id,
        r.character_id,
        r.reserved_amount_usd,
        r.actual_cost_usd,
        r.created_at,
        r.updated_at,

        t.status AS task_status,

        COUNT(u.id) AS usage_record_count,

        COUNT(u.estimated_cost_usd)
          AS usage_cost_record_count,

        COALESCE(
          SUM(u.estimated_cost_usd),
          0
        ) AS usage_estimated_cost_usd

      FROM ai_budget_reservations r

      LEFT JOIN agent_tasks t
        ON t.id = r.task_id

      LEFT JOIN ai_usage u
        ON u.task_id = r.task_id

      WHERE r.status = 'reserved'
        AND datetime(r.created_at) <= datetime(
          'now',
          ?
        )

      GROUP BY
        r.id,
        r.budget_id,
        r.request_key,
        r.task_id,
        r.project_id,
        r.character_id,
        r.reserved_amount_usd,
        r.actual_cost_usd,
        r.created_at,
        r.updated_at,
        t.status

      ORDER BY datetime(r.created_at) ASC

      LIMIT ?
    `).bind(
      ageModifier,
      safeLimit
    ).all();
  } catch (error) {
    throw new Error(
      `Stale budget reservation audit failed: ${
        error instanceof Error
          ? error.message
          : String(error)
      }`
    );
  }

  if (!result || !Array.isArray(result.results)) {
    throw new Error(
      "Invalid stale budget reservation query result."
    );
  }

  const reservations = result.results.map(row => {
    const taskId = normalizeOptionalId(row.task_id);
    const taskStatus = normalizeText(row.task_status, 50);

    const actualCostUsd = normalizeOptionalMoney(
      row.actual_cost_usd
    );

    const reservedAmountUsd = normalizeMoney(
      row.reserved_amount_usd
    );

    const usageRecordCount = normalizeCount(
      row.usage_record_count
    );

    const usageCostRecordCount = normalizeCount(
      row.usage_cost_record_count
    );

    const usageEstimatedCostUsd = normalizeMoney(
      row.usage_estimated_cost_usd
    );

    const estimateReview = reviewReservationEstimate({
      taskStatus,
      taskId,
      reservedAmountUsd,
      usageRecordCount,
      usageCostRecordCount,
      usageEstimatedCostUsd
    });

    return {
      reservationId: normalizeOptionalId(
        row.reservation_id
      ),
      budgetId: normalizeOptionalId(row.budget_id),
      requestKey: normalizeText(row.request_key, 128),
      taskId,
      taskStatus,
      projectId: normalizeOptionalId(row.project_id),
      characterId: normalizeOptionalId(row.character_id),

      reservedAmountUsd,
      actualCostUsd,
      usageEstimatedCostUsd,

      createdAt: normalizeText(row.created_at, 64),
      updatedAt: normalizeText(row.updated_at, 64),

      usageRecordCount,
      usageCostRecordCount,

      classification: classifyReservation(
        taskStatus,
        taskId
      ),

      reservationEstimateStatus:
        estimateReview.reservationEstimateStatus,

      reservationEstimateDifferenceUsd:
        estimateReview.reservationEstimateDifferenceUsd,

      automaticReleaseAllowed: false
    };
  }).filter(item =>
    item.reservationId !== null &&
    item.budgetId !== null &&
    item.requestKey !== null &&
    Number.isFinite(item.reservedAmountUsd) &&
    item.reservedAmountUsd >= 0
  );

  const summary = {
    total: reservations.length,
    activeTasks: 0,
    terminalTasks: 0,
    missingTasks: 0,
    unknownTaskStates: 0,
    estimateMatches: 0,
    estimateMismatches: 0,
    estimateUnavailable: 0,
    estimateIncomplete: 0,
    noUsageRecords: 0,
    notCompared: 0
  };

  for (const reservation of reservations) {
    switch (reservation.classification) {
      case "active_task_do_not_release":
        summary.activeTasks += 1;
        break;

      case "terminal_task_review_required":
        summary.terminalTasks += 1;
        break;

      case "manual_review_missing_task":
        summary.missingTasks += 1;
        break;

      default:
        summary.unknownTaskStates += 1;
    }

    switch (reservation.reservationEstimateStatus) {
      case "reservation_matches_usage_estimate":
        summary.estimateMatches += 1;
        break;

      case "reservation_differs_from_usage_estimate":
        summary.estimateMismatches += 1;
        break;

      case "usage_cost_unavailable":
        summary.estimateUnavailable += 1;
        break;

      case "usage_cost_incomplete":
        summary.estimateIncomplete += 1;
        break;

      case "no_usage_records":
        summary.noUsageRecords += 1;
        break;

      default:
        summary.notCompared += 1;
    }
  }

  return {
    success: true,
    readOnly: true,
    automaticReleasePerformed: false,
    olderThanMinutes: safeOlderThanMinutes,
    limit: safeLimit,
    summary,
    reservations
  };
}
