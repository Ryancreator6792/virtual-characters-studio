
function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required");
  }
}

function validateScope(scopeType, scopeId) {
  if (scopeType === null && scopeId === null) {
    return null;
  }

  if (!["global", "project", "character"].includes(scopeType)) {
    throw new Error("Invalid budget scope type");
  }

  if (scopeType === "global") {
    if (scopeId !== null && Number(scopeId) !== 0) {
      throw new Error("Global scope ID must be 0");
    }

    return 0;
  }

  const id = Number(scopeId);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("A valid positive scope ID is required");
  }

  return id;
}

export async function getAIBudgetReport({
  db,
  scopeType = null,
  scopeId = null
}) {
  validateDatabase(db);

  const safeScopeId = validateScope(
    scopeType,
    scopeId
  );

  const result = await db.prepare(`
    SELECT
      b.id AS budget_id,
      b.scope_type,
      b.scope_id,
      b.daily_limit_usd,
      b.monthly_limit_usd,
      b.enabled,

      COALESCE(u.daily_completed, 0)
        AS daily_completed_usd,

      COALESCE(u.daily_reserved, 0)
        AS daily_reserved_usd,

      COALESCE(u.monthly_completed, 0)
        AS monthly_completed_usd,

      COALESCE(u.monthly_reserved, 0)
        AS monthly_reserved_usd,

      (
        COALESCE(u.daily_completed, 0)
        + COALESCE(u.daily_reserved, 0)
      ) AS daily_committed_usd,

      (
        COALESCE(u.monthly_completed, 0)
        + COALESCE(u.monthly_reserved, 0)
      ) AS monthly_committed_usd,

      CASE
        WHEN b.daily_limit_usd IS NULL THEN NULL
        ELSE b.daily_limit_usd
          - COALESCE(u.daily_completed, 0)
          - COALESCE(u.daily_reserved, 0)
      END AS daily_remaining_usd,

      CASE
        WHEN b.monthly_limit_usd IS NULL THEN NULL
        ELSE b.monthly_limit_usd
          - COALESCE(u.monthly_completed, 0)
          - COALESCE(u.monthly_reserved, 0)
      END AS monthly_remaining_usd

    FROM ai_budgets b

    LEFT JOIN (
      SELECT
        budget_id,

        SUM(
          CASE
            WHEN status = 'completed'
              AND created_at >= date('now')
            THEN COALESCE(actual_cost_usd, 0)
            ELSE 0
          END
        ) AS daily_completed,

        SUM(
          CASE
            WHEN status = 'reserved'
              AND created_at >= date('now')
            THEN reserved_amount_usd
            ELSE 0
          END
        ) AS daily_reserved,

        SUM(
          CASE
            WHEN status = 'completed'
              AND created_at >= date('now', 'start of month')
            THEN COALESCE(actual_cost_usd, 0)
            ELSE 0
          END
        ) AS monthly_completed,

        SUM(
          CASE
            WHEN status = 'reserved'
              AND created_at >= date('now', 'start of month')
            THEN reserved_amount_usd
            ELSE 0
          END
        ) AS monthly_reserved

      FROM ai_budget_reservations
      GROUP BY budget_id
    ) u ON u.budget_id = b.id

    WHERE
      (? IS NULL OR b.scope_type = ?)
      AND
      (? IS NULL OR b.scope_id = ?)

    ORDER BY
      CASE b.scope_type
        WHEN 'global' THEN 1
        WHEN 'project' THEN 2
        WHEN 'character' THEN 3
      END,
      b.scope_id
  `).bind(
    scopeType,
    scopeType,
    safeScopeId,
    safeScopeId
  ).all();

  return {
    success: true,
    currency: "USD",
    timezone: "UTC",
    budgets: result.results ?? []
  };
}
