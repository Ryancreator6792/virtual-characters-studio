import { evaluateVisualExecutionPlanPreflight } from "./visual-execution-plan-preflight.js";


const MAX_BODY_LENGTH = 10000;
const MAX_NOTE_LENGTH = 2000;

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
      "X-Content-Type-Options": "nosniff"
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

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function parseOutputData(value) {
  if (typeof value !== "string" || !value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function validateExecutionPlan(task) {
  if (
    !task ||
    task.task_type !== "episode_visual_execution_plan_create" ||
    task.agent_role !== "visual_director" ||
    task.status !== "completed"
  ) {
    return null;
  }

  const plan = parseOutputData(task.output_data);

  if (
    !plan ||
    plan.documentType !== "episode_visual_execution_plan" ||
    plan.schemaVersion !== "1.0.0" ||
    plan.generationMode !== "deterministic_transform"
  ) {
    return null;
  }

  const policy = plan.executionPolicy;

  if (
    !isObject(policy) ||
    policy.mode !== "review_only" ||
    policy.executionEnabled !== false ||
    policy.generationEnabled !== false ||
    policy.externalAiCallsEnabled !== false ||
    policy.paidGenerationEnabled !== false ||
    policy.publishingEnabled !== false ||
    policy.requiresHumanReview !== true ||
    policy.ownerApprovalRequiredForGeneration !== true
  ) {
    return null;
  }

  return plan;
}

async function readRequestBody(request) {
  const raw = await request.text();

  if (!raw || raw.length > MAX_BODY_LENGTH) {
    return null;
  }

  try {
    const body = JSON.parse(raw);
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
}

async function loadExecutionTask(db, taskId) {
  return db.prepare(`
    SELECT
      id,
      project_id,
      character_id,
      content_id,
      agent_role,
      task_type,
      status,
      output_data,
      created_at,
      completed_at
    FROM agent_tasks
    WHERE id = ?
    LIMIT 1
  `).bind(taskId).first();
}

async function loadReviewHistory(db, taskId) {
  const result = await db.prepare(`
    SELECT
      id,
      execution_plan_task_id,
      decision,
      reviewed_by,
      review_note,
      plan_fingerprint,
      created_at
    FROM visual_execution_plan_reviews
    WHERE execution_plan_task_id = ?
    ORDER BY id DESC
    LIMIT 100
  `).bind(taskId).all();

  return Array.isArray(result.results)
    ? result.results
    : [];
}

function migrationUnavailable(error) {
  const message = String(error?.message || "").toLowerCase();

  return (
    message.includes("no such table") ||
    message.includes("visual_execution_plan_reviews")
  );
}

function taskSummary(task, plan) {
  return {
    id: task.id,
    projectId: task.project_id,
    characterId: task.character_id,
    contentId: task.content_id,
    status: task.status,
    createdAt: task.created_at,
    completedAt: task.completed_at,
    title: plan.sourceVisualPack?.title ?? null,
    totalScenes: plan.sourceVisualPack?.totalScenes ?? null,
    totalAssets: plan.sourceVisualPack?.totalAssets ?? null,
    executionSummary: plan.executionSummary ?? null,
    executionPolicy: plan.executionPolicy
  };
}

export async function handleVisualExecutionPlanReviewRoute(
  request,
  env
) {
  const url = new URL(request.url);

  const match = url.pathname.match(
    /^\/api\/visual-execution-plans\/([1-9][0-9]*)\/(reviews|review|preflight)$/
  );

  if (!match) {
    return null;
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Review database is unavailable."
    }, 503);
  }

  const taskId = Number(match[1]);
  const action = match[2];

  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return jsonResponse({
      error: "Invalid execution plan task ID."
    }, 400);
  }

  if (
    ((action === "reviews" || action === "preflight") && request.method !== "GET") ||
    (action === "review" && request.method !== "POST")
  ) {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  try {
    const task = await loadExecutionTask(env.DB, taskId);

    if (!task) {
      return jsonResponse({
        error: "Execution plan task not found."
      }, 404);
    }

    const plan = validateExecutionPlan(task);

    if (!plan) {
      return jsonResponse({
        error: "Task is not a valid completed visual execution plan."
      }, 409);
    }

    if (action === "preflight") {
      const reviews = await loadReviewHistory(env.DB, taskId);
      const currentFingerprint = await sha256Hex(task.output_data);
      const preflight = evaluateVisualExecutionPlanPreflight({
        taskId,
        plan,
        planFingerprint: currentFingerprint,
        reviews,
        observedAt: new Date().toISOString()
      });
      return jsonResponse({ success: true, preflight });
    }

    if (action === "reviews") {
      const reviews = await loadReviewHistory(env.DB, taskId);
      const currentFingerprint = await sha256Hex(task.output_data);
      const versionedReviews = reviews.map(review => ({ ...review, matchesCurrentPlan: review.plan_fingerprint === currentFingerprint }));
      return jsonResponse({ success: true, task: taskSummary(task, plan), currentPlanFingerprint: currentFingerprint, latestReview: versionedReviews[0] ?? null, reviews: versionedReviews });
    }

    const body = await readRequestBody(request);

    if (!body) {
      return jsonResponse({
        error: "Invalid request body."
      }, 400);
    }

    if (
      body.decision !== "approved" &&
      body.decision !== "rejected"
    ) {
      return jsonResponse({
        error: "decision must be approved or rejected."
      }, 400);
    }

    if (
      Object.keys(body).some(
        key => !["decision", "note"].includes(key)
      )
    ) {
      return jsonResponse({
        error: "Unsupported review fields."
      }, 400);
    }

    let note = null;

    if (body.note !== undefined && body.note !== null) {
      if (
        typeof body.note !== "string" ||
        body.note.length > MAX_NOTE_LENGTH
      ) {
        return jsonResponse({
          error: "Review note must be a string of at most 2000 characters."
        }, 400);
      }

      note = body.note.trim() || null;
    }

    if (body.decision === "rejected" && !note) {
      return jsonResponse({
        error: "A review note is required when rejecting a plan."
      }, 400);
    }

    const planFingerprint = await sha256Hex(task.output_data);
    await env.DB.prepare(`
      INSERT INTO visual_execution_plan_reviews (
        execution_plan_task_id, decision, reviewed_by, review_note, plan_fingerprint
      ) VALUES (?, ?, 'owner', ?, ?)
    `).bind(taskId, body.decision, note, planFingerprint).run();

    const reviews = await loadReviewHistory(
      env.DB,
      taskId
    );

    return jsonResponse({
      success: true,
      message: "Owner review recorded.",
      taskId,
      latestReview: reviews[0] ?? null,
      safety: {
        executionEnabled: false,
        generationEnabled: false,
        externalAiCallsEnabled: false,
        paidGenerationEnabled: false,
        publishingEnabled: false,
        separateGenerationAuthorizationRequired: true
      }
    }, 201);
  } catch (error) {
    if (migrationUnavailable(error)) {
      return jsonResponse({
        error: "Review database migration has not been applied yet."
      }, 503);
    }

    return jsonResponse({
      error: "Visual execution plan review could not be processed."
    }, 500);
  }
}
