
function safeAmount(value, fieldName) {
  const amount = Number(value);

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`${fieldName} must be a valid non-negative number`);
  }

  return Number(amount.toFixed(10));
}

function safeId(value, fieldName) {
  if (value === null || value === undefined) {
    return null;
  }

  const id = Number(value);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`${fieldName} must be a positive integer`);
  }

  return id;
}

function validateDatabase(db) {
  if (
    !db ||
    typeof db.prepare !== "function" ||
    typeof db.batch !== "function"
  ) {
    throw new Error("A valid Cloudflare D1 database is required");
  }
}

function validateRequestKey(requestKey) {
  if (
    typeof requestKey !== "string" ||
    requestKey.trim() === ""
  ) {
    throw new Error("A valid request key is required");
  }

  return requestKey.trim();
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
  const safeCharacterId = safeId(characterId, "characterId");

  const existing = await db.prepare(`
    SELECT id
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

  const budgets = await db.prepare(`
    SELECT id, scope_type, scope_id,
           daily_limit_usd, monthly_limit_usd
    FROM ai_budgets
    WHERE enabled = 1
      AND (
        (scope_type = 'global' AND scope_id = 0)
        OR
        (
          ? IS NOT NULL
          AND scope_type = 'project'
          AND scope_id = ?
        )
        OR
        (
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

  const applicableBudgets = budgets.results ?? [];

  if (applicableBudgets.length === 0) {
    return {
      allowed: true,
      reserved: false,
      reason: "no_active_budget"
    };
  }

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
            OR
            (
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
            OR
            (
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

  const results = await db.batch(statements);

  const successfulReservations = results.filter(
    (result) => Number(result.meta?.changes ?? 0) === 1
  ).length;

  if (successfulReservations !== applicableBudgets.length) {
    await db.prepare(`
      UPDATE ai_budget_reservations
      SET
        status = 'released',
        updated_at = CURRENT_TIMESTAMP
      WHERE request_key = ?
        AND status = 'reserved'
    `).bind(key).run();

    return {
      allowed: false,
      reserved: false,
      reason: "budget_limit_exceeded"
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
  `).bind(actualCost, key).run();

  return {
    updated: Number(result.meta?.changes ?? 0),
    actualCostUsd: actualCost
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

  return {
    released: Number(result.meta?.changes ?? 0)
  };
}
