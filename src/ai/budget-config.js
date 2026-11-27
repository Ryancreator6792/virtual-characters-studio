
function validateDatabase(db) {
  if (
    !db ||
    typeof db.prepare !== "function"
  ) {
    throw new Error(
      "A valid Cloudflare D1 database is required"
    );
  }
}

function validateScope(scopeType, scopeId) {
  const allowedScopes = [
    "global",
    "project",
    "character"
  ];

  if (!allowedScopes.includes(scopeType)) {
    throw new Error("Invalid budget scope type");
  }

  if (scopeType === "global") {
    if (
      scopeId !== null &&
      scopeId !== undefined &&
      Number(scopeId) !== 0
    ) {
      throw new Error(
        "Global scope ID must be 0"
      );
    }

    return 0;
  }

  if (
    scopeId === null ||
    scopeId === undefined ||
    scopeId === ""
  ) {
    throw new Error(
      "A valid positive scope ID is required"
    );
  }

  const id = Number(scopeId);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(
      "A valid positive scope ID is required"
    );
  }

  return id;
}

function validateLimit(value, fieldName) {
  if (value === null || value === undefined) {
    return null;
  }

  if (value === "") {
    throw new Error(
      `${fieldName} must be a non-negative number or null`
    );
  }

  const amount = Number(value);

  if (
    !Number.isFinite(amount) ||
    amount < 0
  ) {
    throw new Error(
      `${fieldName} must be a non-negative number or null`
    );
  }

  return Number(amount.toFixed(10));
}

export async function setAIBudget({
  db,
  scopeType,
  scopeId = null,
  dailyLimitUsd = null,
  monthlyLimitUsd = null,
  enabled = true
}) {
  validateDatabase(db);

  const safeScopeId = validateScope(
    scopeType,
    scopeId
  );

  const dailyLimit = validateLimit(
    dailyLimitUsd,
    "dailyLimitUsd"
  );

  const monthlyLimit = validateLimit(
    monthlyLimitUsd,
    "monthlyLimitUsd"
  );

  if (
    dailyLimit === null &&
    monthlyLimit === null
  ) {
    throw new Error(
      "At least one budget limit is required"
    );
  }

  if (typeof enabled !== "boolean") {
    throw new Error(
      "Enabled must be a boolean"
    );
  }

  const result = await db.prepare(`
    INSERT INTO ai_budgets (
      scope_type,
      scope_id,
      daily_limit_usd,
      monthly_limit_usd,
      enabled
    )
    VALUES (?, ?, ?, ?, ?)

    ON CONFLICT(scope_type, scope_id)
    DO UPDATE SET
      daily_limit_usd = excluded.daily_limit_usd,
      monthly_limit_usd = excluded.monthly_limit_usd,
      enabled = excluded.enabled,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    scopeType,
    safeScopeId,
    dailyLimit,
    monthlyLimit,
    enabled ? 1 : 0
  ).run();

  return {
    success: true,
    scopeType,
    scopeId: safeScopeId,
    dailyLimitUsd: dailyLimit,
    monthlyLimitUsd: monthlyLimit,
    enabled,
    changes: Number(
      result.meta?.changes ?? 0
    )
  };
}

export async function getAIBudget({
  db,
  scopeType,
  scopeId = null
}) {
  validateDatabase(db);

  const safeScopeId = validateScope(
    scopeType,
    scopeId
  );

  const budget = await db.prepare(`
    SELECT
      id,
      scope_type,
      scope_id,
      daily_limit_usd,
      monthly_limit_usd,
      enabled,
      created_at,
      updated_at
    FROM ai_budgets
    WHERE scope_type = ?
      AND scope_id = ?
    LIMIT 1
  `).bind(
    scopeType,
    safeScopeId
  ).first();

  return budget ?? null;
}

export async function listAIBudgets({
  db,
  enabledOnly = false
}) {
  validateDatabase(db);

  if (typeof enabledOnly !== "boolean") {
    throw new Error(
      "enabledOnly must be a boolean"
    );
  }

  const query = enabledOnly
    ? `
      SELECT
        id,
        scope_type,
        scope_id,
        daily_limit_usd,
        monthly_limit_usd,
        enabled,
        created_at,
        updated_at
      FROM ai_budgets
      WHERE enabled = 1
      ORDER BY scope_type, scope_id
    `
    : `
      SELECT
        id,
        scope_type,
        scope_id,
        daily_limit_usd,
        monthly_limit_usd,
        enabled,
        created_at,
        updated_at
      FROM ai_budgets
      ORDER BY scope_type, scope_id
    `;

  const result = await db.prepare(query).all();

  return result.results ?? [];
}

export async function disableAIBudget({
  db,
  scopeType,
  scopeId = null
}) {
  validateDatabase(db);

  const safeScopeId = validateScope(
    scopeType,
    scopeId
  );

  const result = await db.prepare(`
    UPDATE ai_budgets
    SET
      enabled = 0,
      updated_at = CURRENT_TIMESTAMP
    WHERE scope_type = ?
      AND scope_id = ?
  `).bind(
    scopeType,
    safeScopeId
  ).run();

  return {
    success: true,
    disabled: Number(
      result.meta?.changes ?? 0
    ) > 0,
    scopeType,
    scopeId: safeScopeId
  };
}
