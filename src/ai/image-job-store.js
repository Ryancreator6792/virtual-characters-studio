function safeId(value, fieldName = "id") {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }

  return id;
}

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function validateText(value, fieldName, maxLength = 10000) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${fieldName} is required.`);
  }

  const normalized = value.trim();

  if (normalized.length > maxLength) {
    throw new Error(`${fieldName} exceeds the maximum length.`);
  }

  return normalized;
}

function normalizeJob(row) {
  if (!row) return null;

  return {
    id: row.id,
    characterId: row.character_id,
    providerId: row.provider_id,
    modelId: row.model_id,
    status: row.status,
    prompt: row.prompt,
    resultStorageKey: row.result_storage_key,
    resultContentType: row.result_content_type,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    attemptCount: row.attempt_count,
    idempotencyKey: row.idempotency_key,
    metadata: row.metadata_json
      ? JSON.parse(row.metadata_json)
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    completedAt: row.completed_at
  };
}

const JOB_COLUMNS = `
  id,
  character_id,
  provider_id,
  model_id,
  status,
  prompt,
  result_storage_key,
  result_content_type,
  error_code,
  error_message,
  attempt_count,
  idempotency_key,
  metadata_json,
  created_at,
  updated_at,
  started_at,
  completed_at
`;

export async function createImageJob({
  db,
  characterId,
  providerId,
  modelId = null,
  prompt,
  idempotencyKey = null,
  metadata = null
}) {
  validateDatabase(db);

  const safeCharacterId = safeId(characterId, "characterId");
  const safeProviderId = validateText(providerId, "providerId", 128);
  const safePrompt = validateText(prompt, "prompt", 20000);

  const safeModelId = modelId === null
    ? null
    : validateText(modelId, "modelId", 256);

  let safeKey = null;

  if (idempotencyKey !== null) {
    safeKey = validateText(
      idempotencyKey,
      "idempotencyKey",
      128
    );
  }

  if (
    metadata !== null &&
    (typeof metadata !== "object" || Array.isArray(metadata))
  ) {
    throw new Error("metadata must be an object or null.");
  }

  if (safeKey) {
    const existing = await db.prepare(`
      SELECT ${JOB_COLUMNS}
      FROM image_jobs
      WHERE idempotency_key = ?
      LIMIT 1
    `).bind(safeKey).first();

    if (existing) {
      return {
        created: false,
        duplicate: true,
        job: normalizeJob(existing)
      };
    }
  }

  try {
    const result = await db.prepare(`
      INSERT INTO image_jobs (
        character_id,
        provider_id,
        model_id,
        status,
        prompt,
        idempotency_key,
        metadata_json
      )
      VALUES (?, ?, ?, 'queued', ?, ?, ?)
    `).bind(
      safeCharacterId,
      safeProviderId,
      safeModelId,
      safePrompt,
      safeKey,
      metadata === null ? null : JSON.stringify(metadata)
    ).run();

    const jobId = result.meta?.last_row_id;

    if (!jobId) {
      throw new Error("D1 did not return the new image job ID.");
    }

    const job = await getImageJob({
      db,
      jobId
    });

    return {
      created: true,
      duplicate: false,
      job
    };
  } catch (error) {
    if (safeKey) {
      const existing = await db.prepare(`
        SELECT ${JOB_COLUMNS}
        FROM image_jobs
        WHERE idempotency_key = ?
        LIMIT 1
      `).bind(safeKey).first();

      if (existing) {
        return {
          created: false,
          duplicate: true,
          job: normalizeJob(existing)
        };
      }
    }

    throw error;
  }
}

export async function getImageJob({ db, jobId }) {
  validateDatabase(db);

  const id = safeId(jobId, "jobId");

  const row = await db.prepare(`
    SELECT ${JOB_COLUMNS}
    FROM image_jobs
    WHERE id = ?
    LIMIT 1
  `).bind(id).first();

  return normalizeJob(row);
}

export async function listImageJobs({
  db,
  characterId = null,
  status = null,
  limit = 20
}) {
  validateDatabase(db);

  const safeLimit = Number(limit);

  if (!Number.isInteger(safeLimit) || safeLimit < 1) {
    throw new Error("limit must be a positive integer.");
  }

  const boundedLimit = Math.min(safeLimit, 100);

  const conditions = [];
  const values = [];

  if (characterId !== null) {
    conditions.push("character_id = ?");
    values.push(safeId(characterId, "characterId"));
  }

  if (status !== null) {
    const allowedStatuses = [
      "queued",
      "processing",
      "succeeded",
      "failed",
      "cancelled"
    ];

    if (!allowedStatuses.includes(status)) {
      throw new Error("Invalid image job status.");
    }

    conditions.push("status = ?");
    values.push(status);
  }

  const whereClause = conditions.length
    ? `WHERE ${conditions.join(" AND ")}`
    : "";

  const result = await db.prepare(`
    SELECT ${JOB_COLUMNS}
    FROM image_jobs
    ${whereClause}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).bind(
    ...values,
    boundedLimit
  ).all();

  return (result.results ?? []).map(normalizeJob);
}
