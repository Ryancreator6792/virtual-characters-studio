
function safeAmount(value, fieldName) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    throw new Error(`${fieldName} is required`);
  }

  const amount = Number(value);

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(
      `${fieldName} must be a valid non-negative number`
    );
  }

  return Number(amount.toFixed(10));
}

function safeId(value, fieldName) {
  if (value === null || value === undefined) {
    return null;
  }

  const id = Number(value);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(
      `${fieldName} must be a positive integer`
    );
  }

  return id;
}

function validateDatabase(db) {
  if (
    !db ||
    typeof db.prepare !== "function" ||
    typeof db.batch !== "function"
  ) {
    throw new Error(
      "A valid Cloudflare D1 database is required"
    );
  }
}

function validateRequestKey(requestKey) {
  if (
    typeof requestKey !== "string" ||
    requestKey.trim() === ""
  ) {
    throw new Error("A valid request key is required");
  }

  const key = requestKey.trim();

  if (key.length > 128) {
    throw new Error(
      "Request key must not exceed 128 characters"
    );
  }

  return key;
}

function getChanges(result) {
  return Number(result?.meta?.changes ?? 0);
}

async function releasePartialReservations(db, key) {
  const result = await db.prepare(`
    UPDATE ai_budget_reservations
    SET
      status = 'released',
      updated_at = CURRENT_TIMESTAMP
    WHERE request_key = ?
      AND status = 'reserved'
  `).bind(key).run();

  return getChanges(result);
}

export async function reserveAIBudget({
  db,
  requestKey,
  estimatedCostUsd,
  taskId = null,
  projectId = null,
  characterId = null
}) {
  validateDatabase(db);

  const key = validateRequestKey(requestKey);

  const amount = safeAmount(
    estimatedCostUsd,
    "estimatedCostUsd"
  );

  const safeTaskId = safeId(taskId, "taskId");
  const safeProjectId = safeId(projectId, "projectId");
  const safeCharacterId = safeId(
    characterId,
    "characterId"
  );

  // STEP 1: Prevent reuse of an existing request key.

  const existing = await db.prepare(`
    SELECT id, budget_id, status
    FROM ai_budget_reservations
    WHERE request_key = ?
    LIMIT 1
  `).bind(key).first();

  if (existing) {
    return {
      allowed: false,
      reserved: false,
      reason: "duplicate_request_key"
    };
  }

  // STEP 2: Find all applicable active budgets.

  const budgetResult = await db.prepare(`
    SELECT
      id,
      scope_type,
      scope_id,
      daily_limit_usd,
      monthly_limit_usd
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
    ORDER BY
      CASE scope_type
        WHEN 'global' THEN 1
        WHEN 'project' THEN 2
        WHEN 'character' THEN 3
      END
  `).bind(
    safeProjectId,
    safeProjectId,
    safeCharacterId,
    safeCharacterId
  ).all();

  const applicableBudgets =
    budgetResult.results ?? [];

  // FAIL CLOSED:
  // Never allow AI execution without an active budget.

  if (applicableBudgets.length === 0) {
    return {
      allowed: false,
      reserved: false,
      reason: "no_active_budget"
    };
  }

  // STEP 3: Create conditional reservations.
  // Each INSERT checks current committed usage.

  const statements = applicableBudgets.map((budget) => {
    return db.prepare(`
      INSERT INTO ai_budget_reservations (
        budget_id,
        request_key,
        task_id,
        project_id,
        character_id,
        reserved_amount_usd,
        status
      )
      SELECT
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        'reserved'
      WHERE EXISTS (
        SELECT 1
        FROM ai_budgets b
        WHERE b.id = ?
          AND b.enabled = 1

          AND (
            b.daily_limit_usd IS NULL
            OR (
              SELECT COALESCE(
                SUM(
                  CASE
                    WHEN r.status = 'reserved'
                      THEN r.reserved_amount_usd
                    WHEN r.status = 'completed'
                      THEN COALESCE(r.actual_cost_usd, 0)
                    ELSE 0
                  END
                ),
                0
              )
              FROM ai_budget_reservations r
              WHERE r.budget_id = b.id
                AND r.created_at >= date('now')
            ) + ? <= b.daily_limit_usd
          )

          AND (
            b.monthly_limit_usd IS NULL
            OR (
              SELECT COALESCE(
                SUM(
                  CASE
                    WHEN r.status = 'reserved'
                      THEN r.reserved_amount_usd
                    WHEN r.status = 'completed'
                      THEN COALESCE(r.actual_cost_usd, 0)
                    ELSE 0
                  END
                ),
                0
              )
              FROM ai_budget_reservations r
              WHERE r.budget_id = b.id
                AND r.created_at >= date('now', 'start of month')
            ) + ? <= b.monthly_limit_usd
          )
      )
    `).bind(
      budget.id,
      key,
      safeTaskId,
      safeProjectId,
      safeCharacterId,
      amount,
      budget.id,
      amount,
      amount
    );
  });

  let results;

  try {
    results = await db.batch(statements);
  } catch (error) {
    // A concurrent request may have committed the same key
    // after our initial duplicate check.
    // Verify the committed reservation before classifying
    // the transaction error as a duplicate request.

    let duplicateReservation = null;

    try {
      duplicateReservation = await db.prepare(`
        SELECT id, budget_id, status
        FROM ai_budget_reservations
        WHERE request_key = ?
        LIMIT 1
      `).bind(key).first();
    } catch {
      // Keep the original transaction error if verification
      // itself fails. Never treat an unverifiable request
      // as a successful duplicate.
    }

    if (duplicateReservation) {
      return {
        allowed: false,
        reserved: false,
        reason: "duplicate_request_key"
      };
    }

    throw new Error(
      `Budget reservation transaction failed: ${
        error instanceof Error
          ? error.message
          : String(error)
      }`
    );
  }

  // STEP 4: Verify every applicable budget was reserved.

  const successfulReservations = results.filter(
    (result) => getChanges(result) === 1
  ).length;

  if (
    successfulReservations !==
    applicableBudgets.length
  ) {
    let cleanup;

    try {
      cleanup = await releasePartialReservations(
        db,
        key
      );
    } catch (error) {
      return {
        allowed: false,
        reserved: false,
        reason: "budget_limit_exceeded",
        cleanupFailed: true,
        cleanupError: error instanceof Error
          ? error.message
          : String(error)
      };
    }

    return {
      allowed: false,
      reserved: false,
      reason: "budget_limit_exceeded",
      partialReservationsReleased: cleanup
    };
  }

  return {
    allowed: true,
    reserved: true,
    requestKey: key,
    reservedAmountUsd: amount,
    budgetsReserved: successfulReservations
  };
}

export async function completeAIBudgetReservation({
  db,
  requestKey,
  actualCostUsd
}) {
  validateDatabase(db);

  const key = validateRequestKey(requestKey);

  const actualCost = safeAmount(
    actualCostUsd,
    "actualCostUsd"
  );

  const result = await db.prepare(`
    UPDATE ai_budget_reservations
    SET
      actual_cost_usd = ?,
      status = 'completed',
      updated_at = CURRENT_TIMESTAMP
    WHERE request_key = ?
      AND status = 'reserved'
  `).bind(
    actualCost,
    key
  ).run();

  const updated = getChanges(result);

  return {
    updated,
    actualCostUsd: actualCost,
    settled: updated > 0
  };
}

export async function releaseAIBudgetReservation({
  db,
  requestKey
}) {
  validateDatabase(db);

  const key = validateRequestKey(requestKey);

  const result = await db.prepare(`
    UPDATE ai_budget_reservations
    SET
      status = 'released',
      updated_at = CURRENT_TIMESTAMP
    WHERE request_key = ?
      AND status = 'reserved'
  `).bind(key).run();

  const released = getChanges(result);

  return {
    released,
    success: released > 0
  };
}


/**
 * Reserves the same logical AI effect idempotently across retries.
 * Existing reservations are reusable only when every active budget row,
 * amount, scope identity, and status exactly match the original request.
 */
export async function reserveAIBudgetForEffect({
  db,
  requestKey,
  estimatedCostUsd,
  taskId = null,
  projectId = null,
  characterId = null
} = {}) {
  validateDatabase(db);
  const key = validateRequestKey(requestKey);
  const amount = safeAmount(estimatedCostUsd, "estimatedCostUsd");
  const safeTaskId = safeId(taskId, "taskId");
  const safeProjectId = safeId(projectId, "projectId");
  const safeCharacterId = safeId(characterId, "characterId");

  const readExisting = async () => {
    const result = await db.prepare(`
      SELECT budget_id, status, reserved_amount_usd, task_id, project_id, character_id,
        (created_at >= date('now')) AS current_day,
        (created_at >= date('now', 'start of month')) AS current_month
      FROM ai_budget_reservations
      WHERE request_key = ?
      ORDER BY budget_id ASC
    `).bind(key).all();
    return result?.results ?? [];
  };

  const readApplicableBudgets = async () => {
    const result = await db.prepare(`
      SELECT id, scope_type, scope_id, daily_limit_usd, monthly_limit_usd
      FROM ai_budgets
      WHERE enabled = 1
        AND (
          (scope_type = 'global' AND scope_id = 0)
          OR (? IS NOT NULL AND scope_type = 'project' AND scope_id = ?)
          OR (? IS NOT NULL AND scope_type = 'character' AND scope_id = ?)
        )
      ORDER BY CASE scope_type
        WHEN 'global' THEN 1 WHEN 'project' THEN 2 WHEN 'character' THEN 3
      END
    `).bind(safeProjectId, safeProjectId, safeCharacterId, safeCharacterId).all();
    return result?.results ?? [];
  };

  const budgets = await readApplicableBudgets();
  if (budgets.length === 0) {
    return { allowed: false, reserved: false, reason: "no_active_budget" };
  }

  const matchesExisting = rows => {
    if (rows.length !== budgets.length) return false;
    const byBudget = new Map(rows.map(row => [Number(row.budget_id), row]));
    return budgets.every(budget => {
      const row = byBudget.get(Number(budget.id));
      return Boolean(
        row &&
        row.status === "reserved" &&
        Number(row.reserved_amount_usd) === amount &&
        (row.task_id == null ? null : Number(row.task_id)) === safeTaskId &&
        (row.project_id == null ? null : Number(row.project_id)) === safeProjectId &&
        (row.character_id == null ? null : Number(row.character_id)) === safeCharacterId &&
        (budget.daily_limit_usd == null || Number(row.current_day) === 1) &&
        (budget.monthly_limit_usd == null || Number(row.current_month) === 1)
      );
    });
  };

  const existing = await readExisting();
  if (existing.length > 0) {
    if (!matchesExisting(existing)) {
      return { allowed: false, reserved: false, reason: "existing_reservation_conflict" };
    }
    return {
      allowed: true,
      reserved: true,
      idempotent: true,
      requestKey: key,
      reservedAmountUsd: amount,
      budgetsReserved: existing.length
    };
  }

  const created = await reserveAIBudget({
    db,
    requestKey: key,
    estimatedCostUsd: amount,
    taskId: safeTaskId,
    projectId: safeProjectId,
    characterId: safeCharacterId
  });

  if (created.allowed) {
    return { ...created, idempotent: false };
  }
  if (created.reason !== "duplicate_request_key") return created;

  // A concurrent attempt may have committed the same complete reservation.
  const concurrent = await readExisting();
  if (!matchesExisting(concurrent)) {
    return { allowed: false, reserved: false, reason: "existing_reservation_conflict" };
  }
  return {
    allowed: true,
    reserved: true,
    idempotent: true,
    requestKey: key,
    reservedAmountUsd: amount,
    budgetsReserved: concurrent.length
  };
}
