function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with prepared statements and batch support is required.");
  }
}

function positiveId(value, field) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(field + " must be a positive integer.");
  }
  return value;
}

function requiredText(value, field, maxLength = 256) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new Error(field + " is invalid.");
  }
  return value.trim();
}

function digest(value, field) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) {
    throw new Error(field + " must be a lowercase SHA-256 digest.");
  }
  return value;
}

function timestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date.toISOString();
}

/**
 * Atomically consumes one exact owner approval and appends its immutable receipt.
 *
 * This is a storage primitive, not authentication or authorization. The caller
 * must first resolve the verified owner principal, load trusted task/effect/
 * approval data, and evaluate the owner authorization policy. The approval
 * tuple is repeated in the conditional UPDATE so stale or mismatched data
 * cannot consume a different grant. Keep this module disconnected from routes,
 * executors, Queue, Cron, and Worker entrypoints until separately reviewed.
 */
export async function consumeOwnerReconciliationApproval({
  db,
  approvalId,
  ownerId,
  taskId,
  effectId,
  resolution,
  operationKey,
  requestFingerprint,
  evidenceDigest,
  now = Date.now()
} = {}) {
  validateDatabase(db);
  const id = requiredText(approvalId, "approvalId", 128);
  if (ownerId !== "owner") throw new Error("ownerId must be the verified owner identifier.");
  const task = positiveId(taskId, "taskId");
  const effect = positiveId(effectId, "effectId");
  if (!["applied", "not_applied"].includes(resolution)) {
    throw new Error("resolution is invalid.");
  }
  const operation = requiredText(operationKey, "operationKey");
  const fingerprint = digest(requestFingerprint, "requestFingerprint");
  const evidence = digest(evidenceDigest, "evidenceDigest");
  const consumedAt = timestamp(now);

  const consume = db.prepare(`
    UPDATE owner_reconciliation_approvals
    SET consumed_at = ?
    WHERE approval_id = ?
      AND owner_id = ?
      AND task_id = ?
      AND effect_id = ?
      AND resolution = ?
      AND operation_key = ?
      AND request_fingerprint = ?
      AND evidence_digest = ?
      AND consumed_at IS NULL
      AND revoked_at IS NULL
      AND expires_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
      AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) = expires_at
      AND expires_at > ?
  `).bind(consumedAt, id, ownerId, task, effect, resolution, operation,
    fingerprint, evidence, consumedAt);

  const receipt = db.prepare(`
    INSERT INTO owner_reconciliation_approval_audit (
      approval_id, owner_id, task_id, effect_id, resolution,
      operation_key, request_fingerprint, evidence_digest, consumed_at
    )
    SELECT approval_id, owner_id, task_id, effect_id, resolution,
      operation_key, request_fingerprint, evidence_digest, consumed_at
    FROM owner_reconciliation_approvals
    WHERE approval_id = ?
      AND consumed_at = ?
      AND NOT EXISTS (
        SELECT 1 FROM owner_reconciliation_approval_audit
        WHERE approval_id = ?
      )
  `).bind(id, consumedAt, id);

  // D1 batch is transactional. If receipt insertion fails, the consumption
  // update rolls back too; a retry can never observe a consumed grant without
  // its corresponding audit receipt.
  const results = await db.batch([consume, receipt]);
  const changed = Number(results?.[0]?.meta?.changes ?? 0) === 1;
  const audited = Number(results?.[1]?.meta?.changes ?? 0) === 1;

  if (!changed) return { consumed: false, reason: "approval_not_current_or_tuple_mismatch" };
  if (!audited) throw new Error("Owner reconciliation approval audit receipt is inconsistent.");

  return {
    consumed: true,
    approvalId: id,
    taskId: task,
    effectId: effect,
    resolution,
    consumedAt,
    audit: { recorded: true }
  };
}
