
import { getImageJob } from "./image-job-store.js";

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function safeId(value, fieldName = "jobId") {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }

  return id;
}

function requiredText(value, fieldName, maxLength = 512) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${fieldName} is required.`);
  }

  const normalized = value.trim();

  if (normalized.length > maxLength) {
    throw new Error(`${fieldName} exceeds the maximum length.`);
  }

  return normalized;
}

async function transitionJob({
  db,
  jobId,
  allowedCurrentStatuses,
  updateSql,
  values
}) {
  validateDatabase(db);
  const id = safeId(jobId);

  const current = await getImageJob({ db, jobId: id });

  if (!current) {
    throw new Error("Image job not found.");
  }

  if (!allowedCurrentStatuses.includes(current.status)) {
    throw new Error(
      `Invalid image job transition from "${current.status}".`
    );
  }

  const placeholders = allowedCurrentStatuses
    .map(() => "?")
    .join(", ");

  const result = await db.prepare(`
    UPDATE image_jobs
    SET ${updateSql}
    WHERE id = ?
      AND status IN (${placeholders})
  `).bind(
    ...values,
    id,
    ...allowedCurrentStatuses
  ).run();

  if ((result.meta?.changes ?? 0) !== 1) {
    throw new Error(
      "Image job transition conflict. Reload the job and retry."
    );
  }

  return {
    updated: true,
    job: await getImageJob({ db, jobId: id })
  };
}

export async function markImageJobProcessing({ db, jobId }) {
  return transitionJob({
    db,
    jobId,
    allowedCurrentStatuses: ["queued"],
    updateSql: `
      status = 'processing',
      attempt_count = attempt_count + 1,
      started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      completed_at = NULL,
      error_code = NULL,
      error_message = NULL,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `,
    values: []
  });
}

export async function markImageJobSucceeded({
  db,
  jobId,
  resultStorageKey,
  resultContentType = "image/png"
}) {
  const storageKey = requiredText(
    resultStorageKey,
    "resultStorageKey",
    1024
  );

  const contentType = requiredText(
    resultContentType,
    "resultContentType",
    128
  );

  return transitionJob({
    db,
    jobId,
    allowedCurrentStatuses: ["processing"],
    updateSql: `
      status = 'succeeded',
      result_storage_key = ?,
      result_content_type = ?,
      error_code = NULL,
      error_message = NULL,
      completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `,
    values: [storageKey, contentType]
  });
}

export async function markImageJobFailed({
  db,
  jobId,
  errorCode,
  errorMessage
}) {
  const code = requiredText(errorCode, "errorCode", 128);
  const message = requiredText(errorMessage, "errorMessage", 2000);

  return transitionJob({
    db,
    jobId,
    allowedCurrentStatuses: ["processing"],
    updateSql: `
      status = 'failed',
      error_code = ?,
      error_message = ?,
      completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `,
    values: [code, message]
  });
}

export async function cancelImageJob({ db, jobId }) {
  return transitionJob({
    db,
    jobId,
    allowedCurrentStatuses: ["queued", "processing"],
    updateSql: `
      status = 'cancelled',
      completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `,
    values: []
  });
}
