const FINGERPRINT_VERSION = "v1";

function selectTask(task) {
  if (!task || typeof task !== "object") return null;
  return {
    agentRole: task.agentRole ?? null,
    taskType: task.taskType ?? null,
    status: task.status ?? null,
    recoveryState: task.recoveryState ?? null,
    leaseGeneration: task.leaseGeneration ?? null,
    recoveryTransitionId: task.recoveryTransitionId ?? null,
    attempts: task.attempts ?? null,
    updatedAt: task.updatedAt ?? null,
    lease: task.lease ? {
      hasToken: task.lease.hasToken ?? null,
      active: task.lease.active ?? null,
      expiresAt: task.lease.expiresAt ?? null
    } : null,
    checkpoint: task.checkpoint ? {
      present: task.checkpoint.present ?? null,
      valid: task.checkpoint.valid ?? null,
      stageKey: task.checkpoint.stageKey ?? null,
      stageVersion: task.checkpoint.stageVersion ?? null,
      digest: task.checkpoint.digest ?? null
    } : null
  };
}

/**
 * Hash only the bounded predicates consumed by the manual-resume evaluator.
 * The returned digest is safe to expose; the selected values and checkpoint
 * body are never returned by this module.
 */
export async function createOwnerManualResumeInspectionFingerprint(
  inspection,
  cryptoProvider = globalThis.crypto
) {
  if (!inspection || typeof inspection !== "object" ||
      !cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A valid inspection and SHA-256 provider are required.");
  }

  const evidence = inspection.evidence;
  const approvals = inspection.approvals;
  const commits = inspection.commits;
  const reconciliationLease = inspection.reconciliationLease;
  const canonical = {
    version: FINGERPRINT_VERSION,
    taskId: inspection.taskId ?? null,
    observedAt: inspection.observedAt ?? null,
    safeToResume: inspection.safeToResume ?? null,
    executionInvoked: inspection.executionInvoked ?? null,
    task: selectTask(inspection.task),
    executionPolicy: inspection.executionPolicy ? {
      registryVersion: inspection.executionPolicy.registryVersion ?? null,
      resumePolicyVersion: inspection.executionPolicy.resumePolicyVersion ?? null,
      agentEnabled: inspection.executionPolicy.agentEnabled ?? null,
      agentMaxRetries: inspection.executionPolicy.agentMaxRetries ?? null,
      maxAttempts: inspection.executionPolicy.maxAttempts ?? null,
      durableExecutorAllowed: inspection.executionPolicy.durableExecutorAllowed ?? null,
      restartSafeWithoutCheckpoint: inspection.executionPolicy.restartSafeWithoutCheckpoint ?? null,
      checkpointResumeEnabled: inspection.executionPolicy.checkpointResumeEnabled ?? null
    } : null,
    evidence: evidence ? {
      verified: evidence.verified ?? null,
      effectCount: evidence.effectCount ?? null,
      issues: Array.isArray(evidence.issues) ? evidence.issues.map(item => ({
        code: item?.code ?? null
      })) : null,
      effects: Array.isArray(evidence.effects) ? evidence.effects.map(item => ({
        effectId: item?.effectId ?? null,
        state: item?.state ?? null,
        operationType: item?.operationType ?? null,
        attemptGeneration: item?.attemptGeneration ?? null,
        lastLeaseGeneration: item?.lastLeaseGeneration ?? null,
        createdAt: item?.createdAt ?? null,
        updatedAt: item?.updatedAt ?? null,
        resolvedAt: item?.resolvedAt ?? null
      })) : null
    } : null,
    reconciliationLease: reconciliationLease ? {
      present: reconciliationLease.present ?? null,
      active: reconciliationLease.active ?? null,
      actorId: reconciliationLease.actorId ?? null,
      generation: reconciliationLease.generation ?? null,
      expiresAt: reconciliationLease.expiresAt ?? null
    } : null,
    approvals: approvals ? {
      pendingCount: approvals.pendingCount ?? null,
      records: Array.isArray(approvals.records) ? approvals.records.map(item => ({
        approvalId: item?.approvalId ?? null,
        expiresAt: item?.expiresAt ?? null,
        consumedAt: item?.consumedAt ?? null,
        revokedAt: item?.revokedAt ?? null
      })) : null
    } : null,
    commits: commits ? {
      count: commits.count ?? null,
      outcomes: Array.isArray(commits.outcomes) ? commits.outcomes.map(item => ({
        effectId: item?.effectId ?? null,
        resolution: item?.resolution ?? null,
        leaseGeneration: item?.leaseGeneration ?? null,
        committedAt: item?.committedAt ?? null
      })) : null
    } : null
  };

  const bytes = new TextEncoder().encode(JSON.stringify(canonical));
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return {
    version: FINGERPRINT_VERSION,
    sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
  };
}
