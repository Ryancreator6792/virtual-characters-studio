import { inspectDurableTaskRecovery } from "./agent-task-recovery-inspection.js";
import { validateFreshManualResumeInspection } from "./owner-manual-resume-authorization-policy.js";
import { issueOwnerManualResumeAuthorization } from "./owner-manual-resume-authorization-store.js";
import { createOwnerManualResumeInspectionFingerprint } from "./owner-manual-resume-inspection-fingerprint.js";

const MAX_AUTHORIZATION_LIFETIME_MS = 15 * 60 * 1000;

function validTaskId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function normalizeNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("now must be a valid timestamp.");
  return date;
}

function canonicalInspectionDigestInput(inspection, snapshotFingerprint) {
  // Explicit field selection prevents future incidental report fields (or
  // non-deterministic metadata) from silently changing the authorization tuple.
  return JSON.stringify({
    // Version the tuple so future schema changes cannot silently collide.
    schema: "owner-manual-resume-inspection:v4",
    // Bind the public versioned snapshot identity into the persisted owner
    // authorization digest. The fingerprint excludes observation time.
    snapshotFingerprint,
    taskId: inspection.taskId,
    // observedAt, classification, lease.active, approvals.pendingCount and
    // report section timestamps are time-derived observations, not identity.
    safeToResume: inspection.safeToResume,
    executionInvoked: inspection.executionInvoked,
    task: {
      agentRole: inspection.task.agentRole,
      taskType: inspection.task.taskType,
      status: inspection.task.status,
      recoveryState: inspection.task.recoveryState,
      leaseGeneration: inspection.task.leaseGeneration,
      recoveryTransitionId: inspection.task.recoveryTransitionId ?? null,
      attempts: inspection.task.attempts,
      lease: inspection.task.lease,
      checkpoint: inspection.task.checkpoint,
      updatedAt: inspection.task.updatedAt
    },
    executionPolicy: inspection.executionPolicy,
    evidence: {
      verified: inspection.evidence.verified,
      effectCount: inspection.evidence.effectCount,
      auditCount: inspection.evidence.auditCount,
      unknownEffectCount: inspection.evidence.unknownEffectCount,
      effects: inspection.evidence.effects,
      issues: inspection.evidence.issues,
      fingerprintInput: inspection.evidence.fingerprintInput
    },
    reconciliationLease: {
      present: inspection.reconciliationLease.present,
      actorId: inspection.reconciliationLease.actorId,
      generation: inspection.reconciliationLease.generation,
      expiresAt: inspection.reconciliationLease.expiresAt
    },
    approvals: {
      count: inspection.approvals.count,
      consumedCount: inspection.approvals.consumedCount,
      revokedCount: inspection.approvals.revokedCount,
      records: inspection.approvals.records
    },
    commits: inspection.commits
  });
}

export async function digestOwnerManualResumeInspection(inspection, cryptoProvider = globalThis.crypto) {
  if (typeof inspection?.evidence?.fingerprintInput !== "string" ||
      !Array.isArray(inspection?.approvals?.records)) {
    throw new Error("Stable recovery evidence and approval snapshots are required.");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("Cryptographic digest support is unavailable.");
  }
  const snapshotFingerprint = await createOwnerManualResumeInspectionFingerprint(
    inspection,
    cryptoProvider
  );
  const bytes = new TextEncoder().encode(
    canonicalInspectionDigestInput(inspection, snapshotFingerprint)
  );
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Trusted server-side issuance composition.
 *
 * principal must come directly from resolveOwnerAccessPrincipal using the
 * Worker execution context. Task state and inspection are always loaded here
 * from D1; callers cannot provide snapshots or digests. This issues an
 * authorization receipt only and never consumes it or resumes a task.
 */
export async function issueFreshOwnerManualResumeAuthorization({
  db,
  principal,
  taskId,
  now = Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!validTaskId(taskId)) {
    return Object.freeze({ issued: false, reason: "task_id_invalid", executionInvoked: false });
  }
  const observedNow = normalizeNow(now);
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    return Object.freeze({ issued: false, reason: "authorization_storage_unavailable", executionInvoked: false });
  }
  if (!principal || principal.authenticated !== true ||
      principal.type !== "owner" || principal.id !== "owner") {
    return Object.freeze({ issued: false, reason: "verified_owner_required", executionInvoked: false });
  }

  let currentTask;
  let inspection;
  try {
    currentTask = await db.prepare(`
      SELECT id, status, recovery_state, lease_generation, updated_at
      FROM agent_tasks WHERE id = ? LIMIT 1
    `).bind(taskId).first();
    if (!currentTask) {
      return Object.freeze({ issued: false, reason: "task_not_found", executionInvoked: false });
    }
    inspection = await inspectDurableTaskRecovery({ db, taskId, now: observedNow });
  } catch {
    return Object.freeze({ issued: false, reason: "recovery_inspection_unavailable", executionInvoked: false });
  }

  const binding = validateFreshManualResumeInspection({
    inspection,
    currentTask,
    now: observedNow,
    maxAgeMs: 60_000
  });
  if (!binding.valid) {
    return Object.freeze({ issued: false, reason: binding.reason, executionInvoked: false });
  }

  let inspectionDigest;
  try {
    inspectionDigest = await digestOwnerManualResumeInspection(inspection, cryptoProvider);
  } catch {
    return Object.freeze({ issued: false, reason: "inspection_digest_unavailable", executionInvoked: false });
  }

  const issuedAt = observedNow.toISOString();
  const expiresAt = new Date(observedNow.getTime() + MAX_AUTHORIZATION_LIFETIME_MS).toISOString();
  let persisted;
  try {
    persisted = await issueOwnerManualResumeAuthorization({
      db,
      principal,
      authorizationId: cryptoProvider.randomUUID(),
      auditEventId: cryptoProvider.randomUUID(),
      taskId,
      inspectionDigest,
      issuedAt,
      expiresAt
    });
  } catch {
    return Object.freeze({ issued: false, reason: "authorization_persistence_failed", executionInvoked: false });
  }

  return Object.freeze({
    issued: true,
    authorization: {
      authorizationId: persisted.authorizationId,
      taskId: persisted.taskId,
      scope: persisted.scope,
      issuedAt: persisted.issuedAt,
      expiresAt: persisted.expiresAt
    },
    inspection: {
      observedAt: binding.observedAt,
      classification: inspection.classification,
      evidenceVerified: inspection.evidence.verified,
      leaseGeneration: binding.leaseGeneration
    },
    auditRecorded: true,
    executionInvoked: false,
    authorizationConsumed: false,
    taskResumed: false
  });
}
