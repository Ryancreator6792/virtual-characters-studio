
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_SCAN_LIMIT = 100;

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.ADMIN_API_TOKEN;

  return Boolean(
    token &&
    request.headers.get("Authorization") === `Bearer ${token}`
  );
}

function readLimit(url) {
  const values = url.searchParams.getAll("limit");

  if (values.length === 0) {
    return DEFAULT_LIMIT;
  }

  if (
    values.length !== 1 ||
    !/^[0-9]+$/.test(values[0])
  ) {
    return null;
  }

  const value = Number(values[0]);

  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > MAX_LIMIT
  ) {
    return null;
  }

  return value;
}

function parseObject(value) {
  if (typeof value !== "string" || !value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value);

    return parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function isValidExecutionPlan(task, plan) {
  if (
    task.task_type !== "episode_visual_execution_plan_create" ||
    task.agent_role !== "visual_director" ||
    task.status !== "completed"
  ) {
    return false;
  }

  if (
    !plan ||
    plan.documentType !== "episode_visual_execution_plan" ||
    plan.schemaVersion !== "1.0.0" ||
    plan.generationMode !== "deterministic_transform"
  ) {
    return false;
  }

  const policy = plan.executionPolicy;

  return Boolean(
    policy &&
    typeof policy === "object" &&
    policy.mode === "review_only" &&
    policy.executionEnabled === false &&
    policy.generationEnabled === false &&
    policy.externalAiCallsEnabled === false &&
    policy.paidGenerationEnabled === false &&
    policy.publishingEnabled === false &&
    policy.requiresHumanReview === true &&
    policy.ownerApprovalRequiredForGeneration === true
  );
}

function normalizeText(value, maxLength = 200) {
  return typeof value === "string"
    ? value.trim().slice(0, maxLength)
    : null;
}

function normalizePositiveId(value) {
  const number = Number(value);

  return Number.isSafeInteger(number) && number > 0
    ? number
    : null;
}

function summarizePlan(task, plan, currentFingerprint) {
  const summary = {
    taskId: normalizePositiveId(task.id),
    projectId: normalizePositiveId(task.project_id),
    characterId: normalizePositiveId(task.character_id),
    contentId: normalizePositiveId(task.content_id),
    status: "completed",
    createdAt: normalizeText(task.created_at, 50),
    completedAt: normalizeText(task.completed_at, 50),
    title: normalizeText(
      plan.sourceVisualPack?.title
    ),
    totalScenes: normalizePositiveId(
      plan.sourceVisualPack?.totalScenes
    ),
    totalAssets: normalizePositiveId(
      plan.sourceVisualPack?.totalAssets
    ),
    reviewOnly: true,
    generationEnabled: false,
    paidGenerationEnabled: false
  };

  const decision = task.latest_review_decision;

  if (decision === "approved" || decision === "rejected") {
    const versionMatches = task.latest_review_plan_fingerprint === currentFingerprint;
    summary.reviewStatus = versionMatches ? decision : "stale";
    summary.latestReview = {
      versionMatches,
      decision,
      reviewedBy: normalizeText(
        task.latest_reviewed_by,
        100
      ),
      note: normalizeText(
        task.latest_review_note,
        2000
      ),
      createdAt: normalizeText(
        task.latest_review_created_at,
        50
      )
    };
  }

  return summary;
}

export async function handleVisualExecutionPlanListRoute(
  request,
  env
) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/visual-execution-plans") {
    return null;
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  const limit = readLimit(url);

  if (limit === null) {
    return jsonResponse({
      error: "Limit must be an integer between 1 and 50."
    }, 400);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Execution plan database is unavailable."
    }, 503);
  }

  try {
    const result = await env.DB.prepare(`
      SELECT
        task.id,
        task.project_id,
        task.character_id,
        task.content_id,
        task.agent_role,
        task.task_type,
        task.status,
        task.output_data,
        task.created_at,
        task.completed_at,
        latest_review.decision AS latest_review_decision,
        latest_review.reviewed_by AS latest_reviewed_by,
        latest_review.review_note AS latest_review_note,
        latest_review.plan_fingerprint AS latest_review_plan_fingerprint,
        latest_review.created_at AS latest_review_created_at
      FROM agent_tasks AS task
      LEFT JOIN visual_execution_plan_reviews AS latest_review
        ON latest_review.id = (
          SELECT MAX(review.id)
          FROM visual_execution_plan_reviews AS review
          WHERE review.execution_plan_task_id = task.id
        )
      WHERE
        task.task_type = 'episode_visual_execution_plan_create'
        AND task.agent_role = 'visual_director'
        AND task.status = 'completed'
      ORDER BY task.id DESC
      LIMIT ?
    `).bind(MAX_SCAN_LIMIT).all();

    if (!Array.isArray(result?.results)) {
      throw new Error("Invalid execution plan query result.");
    }

    const plans = [];

    for (const task of result.results) {
      const plan = parseObject(task.output_data);

      if (!isValidExecutionPlan(task, plan)) {
        continue;
      }

      const currentFingerprint = await sha256Hex(task.output_data);
      const summary = summarizePlan(task, plan, currentFingerprint);
      if (!summary.reviewStatus) summary.reviewStatus = "pending";

      if (summary.taskId) {
        plans.push(summary);
      }

      if (plans.length >= limit) {
        break;
      }
    }

    return jsonResponse({
      success: true,
      plans,
      returnedPlans: plans.length,
      limit,
      readOnly: true,
      safety: {
        taskExecutionEnabled: false,
        imageGenerationEnabled: false,
        externalAiCallsEnabled: false,
        paidGenerationEnabled: false,
        publishingEnabled: false
      }
    });
  } catch {
    return jsonResponse({
      error: "Visual execution plans could not be loaded."
    }, 500);
  }
}
