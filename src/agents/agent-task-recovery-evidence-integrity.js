const EFFECT_STATES = new Set(["prepared","dispatching","applied","not_applied","unknown","reconciled_applied","reconciled_not_applied"]);
const EFFECT_TRANSITIONS = {prepared:new Set(["dispatching","not_applied"]),dispatching:new Set(["applied","not_applied","unknown"]),unknown:new Set(["reconciled_applied","reconciled_not_applied"])};
const TASK_RECOVERY_STATES = new Set(["legacy","ready","retry_wait","awaiting_reconciliation","dead_letter","cancelled"]);
const RECOVERY_STATES = new Set(["retry_wait","awaiting_reconciliation","dead_letter"]);
const RECOVERY_STATUS_BY_STATE = {ready:"processing",retry_wait:"queued",awaiting_reconciliation:"failed",dead_letter:"failed"};
const DECISION_BY_STATE = {retry_wait:"reclaim_ready",awaiting_reconciliation:"awaiting_reconciliation",dead_letter:"dead_letter"};
const RECOVERY_DECISIONS = new Set(["reclaim_ready","awaiting_reconciliation","dead_letter"]);
const AUDIT_STAGES = new Set(["dry_run","preview","recover"]);
const AUDIT_REASONS = new Set(["task_not_found","task_identity_mismatch","lease_not_expired","expired_lease_requires_side_effect_journal_and_retry_policy","due_retry_still_requires_allowlist_and_authorization_checks","retry_not_due","reconciliation_required","task_not_recovery_eligible","recovery_failed_closed","executor_failed_closed","task_not_found_or_agent_mismatch","lease_active","lease_changed_or_already_recovered","unspecified"]);
const AUDIT_DECISIONS = new Set([
  "skip","defer","requires_recovery_classification","eligible_for_executor_preflight",
  "reclaim_ready","awaiting_reconciliation","dead_letter","error","execution_attempted","unspecified"
]);
const issue = (code, details={}) => ({code,...details});
const validTimestamp = value => typeof value==="string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString()===value;
const validEventId = value => typeof value==="string" && /^[0-9a-f]{32}$/.test(value);
const validText = (value,max) => typeof value==="string" && value.length>0 && value.length<=max;

function verifyEffect(effect, events) {
  const issues=[];
  if (!Number.isSafeInteger(effect.id)||effect.id<1||!Number.isSafeInteger(effect.task_id)||effect.task_id<1||
      !validText(effect.operation_key,256)||!validText(effect.operation_type,80)||
      (effect.correlation_id!=null&&!validText(effect.correlation_id,128))||
      !/^[a-f0-9]{64}$/.test(effect.request_fingerprint??"")||
      !Number.isSafeInteger(effect.attempt_generation)||effect.attempt_generation<1||
      !Number.isSafeInteger(effect.last_lease_generation)||effect.last_lease_generation<effect.attempt_generation||
      !EFFECT_STATES.has(effect.state)||!validTimestamp(effect.created_at)||!validTimestamp(effect.updated_at)) {
    issues.push(issue("effect_record_invalid",{effectId:effect.id}));
  }
  if (!events.length) {
    issues.push(issue("effect_event_history_missing",{effectId:effect.id}));
    return issues;
  }
  let previousState=null, previousGeneration=effect.attempt_generation, previousCreatedAt=null;
  for (let i=0;i<events.length;i++) {
    const event=events[i], first=i===0;
    if (event.effect_id!==effect.id||event.task_id!==effect.task_id||(event.correlation_id??null)!==(effect.correlation_id??null)||!validEventId(event.event_id)||
        !validTimestamp(event.created_at)||!Number.isSafeInteger(event.attempt_generation)||
        event.attempt_generation<effect.attempt_generation||event.attempt_generation<previousGeneration||
        event.event_type!=="effect."+event.to_state) {
      issues.push(issue("effect_event_identity_or_generation_invalid",{effectId:effect.id,eventId:event.event_id??null}));
    }
    if (!first&&validTimestamp(previousCreatedAt)&&validTimestamp(event.created_at)&&event.created_at<previousCreatedAt) {
      issues.push(issue("effect_event_timestamp_regression",{effectId:effect.id,eventId:event.event_id??null}));
    }
    if (first) {
      if (event.from_state!==null||event.to_state!=="prepared"||
          event.attempt_generation!==effect.attempt_generation||event.created_at!==effect.created_at) {
        issues.push(issue("effect_event_initial_evidence_invalid",{effectId:effect.id}));
      }
    } else if (event.from_state!==previousState||!EFFECT_TRANSITIONS[previousState]?.has(event.to_state)) {
      issues.push(issue("effect_event_chain_discontinuity",{effectId:effect.id,eventId:event.event_id??null}));
    }
    if (!EFFECT_STATES.has(event.to_state)) issues.push(issue("effect_event_state_invalid",{effectId:effect.id,eventId:event.event_id??null}));
    previousState=event.to_state;
    previousCreatedAt=event.created_at;
    if (Number.isSafeInteger(event.attempt_generation)) previousGeneration=event.attempt_generation;
  }
  const last=events[events.length-1];
  if (last.to_state!==effect.state||last.attempt_generation!==effect.last_lease_generation||last.created_at!==effect.updated_at) {
    issues.push(issue("effect_snapshot_does_not_match_event_history",{effectId:effect.id}));
  }
  const resolved=["applied","not_applied","unknown","reconciled_applied","reconciled_not_applied"].includes(effect.state);
  if ((resolved&&(!validTimestamp(effect.resolved_at)||effect.resolved_at!==effect.updated_at))||(!resolved&&effect.resolved_at!==null)) {
    issues.push(issue("effect_resolution_timestamp_inconsistent",{effectId:effect.id}));
  }
  return issues;
}

/** Read-only integrity inspection; never mutates task, journal, audit, Queue, or provider state. */
export async function verifyAgentTaskRecoveryEvidence({db,taskId}={}) {
  if (!db||typeof db.prepare!=="function") throw new Error("A read-only database with prepared statements is required.");
  if (!Number.isSafeInteger(taskId)||taskId<1) throw new Error("taskId must be a positive integer.");
  const task=await db.prepare("SELECT id,agent_role,status,recovery_state,recovery_transition_id,lease_token,lease_generation,lease_expires_at,next_attempt_at FROM agent_tasks WHERE id=? LIMIT 1").bind(taskId).first();
  if (!task) return {verified:false,taskId,effectCount:0,auditCount:0,issues:[issue("task_not_found")]};
  const taskStateIssues=[];
  if (!TASK_RECOVERY_STATES.has(task.recovery_state)) {
    taskStateIssues.push(issue("recovery_state_invalid",{recoveryState:task.recovery_state??null}));
  }
  if (task.recovery_transition_id!=null&&!validEventId(task.recovery_transition_id)) {
    taskStateIssues.push(issue("recovery_transition_id_invalid"));
  }
  if (task.recovery_state==="ready" && task.status==="processing" &&
      (!validText(task.lease_token,128)||task.lease_token.length<16||
       !Number.isSafeInteger(task.lease_generation)||task.lease_generation<1||
       !validTimestamp(task.lease_expires_at))) {
    taskStateIssues.push(issue("recovery_processing_lease_invalid"));
  }
  if (task.recovery_state==="retry_wait" && task.status==="queued" && !validTimestamp(task.next_attempt_at)) {
    taskStateIssues.push(issue("recovery_retry_schedule_invalid"));
  }
  const [effectsResult,auditsResult]=await Promise.all([
    db.prepare("SELECT id,task_id,operation_key,operation_type,request_fingerprint,correlation_id,attempt_generation,last_lease_generation,state,created_at,updated_at,resolved_at FROM agent_task_effects WHERE task_id=? ORDER BY id ASC").bind(taskId).all(),
    db.prepare("SELECT event_id,task_id,agent_id,stage,decision,reason_code,observed_at,created_at FROM agent_task_recovery_audit WHERE task_id=? ORDER BY created_at ASC,event_id ASC").bind(taskId).all()
  ]);
  const effects=effectsResult?.results??[], audits=auditsResult?.results??[], issues=[...taskStateIssues], keys=new Set();
  const effectSnapshots = [];
  for (const effect of effects) {
    if (keys.has(effect.operation_key)) issues.push(issue("duplicate_effect_operation_key",{effectId:effect.id}));
    keys.add(effect.operation_key);
    const eventResult=await db.prepare("SELECT event_id,effect_id,task_id,event_type,from_state,to_state,attempt_generation,correlation_id,created_at FROM agent_task_effect_events WHERE effect_id=? ORDER BY rowid ASC").bind(effect.id).all();
    const events = eventResult?.results ?? [];
    issues.push(...verifyEffect(effect,events));
    effectSnapshots.push({
      id: effect.id, taskId: effect.task_id, operationKey: effect.operation_key,
      operationType: effect.operation_type, requestFingerprint: effect.request_fingerprint,
      correlationId: effect.correlation_id??null, attemptGeneration: effect.attempt_generation, lastLeaseGeneration: effect.last_lease_generation,
      state: effect.state, createdAt: effect.created_at, updatedAt: effect.updated_at,
      resolvedAt: effect.resolved_at,
      events: events.map(event => ({
        eventId: event.event_id, effectId: event.effect_id, taskId: event.task_id,
        eventType: event.event_type, fromState: event.from_state, toState: event.to_state,
        correlationId: event.correlation_id??null, attemptGeneration: event.attempt_generation, createdAt: event.created_at
      }))
    });
  }
  for (const audit of audits) {
    if (!validEventId(audit.event_id)||audit.task_id!==task.id||audit.agent_id!==task.agent_role||
        !AUDIT_STAGES.has(audit.stage)||!AUDIT_DECISIONS.has(audit.decision)||!AUDIT_REASONS.has(audit.reason_code)||
        !validTimestamp(audit.observed_at)||!validTimestamp(audit.created_at)) {
      issues.push(issue("recovery_audit_record_invalid",{eventId:audit.event_id??null}));
    }
  }
  if (Object.hasOwn(RECOVERY_STATUS_BY_STATE,task.recovery_state) && task.status!==RECOVERY_STATUS_BY_STATE[task.recovery_state]) {
    issues.push(issue("recovery_state_status_mismatch",{recoveryState:task.recovery_state,status:task.status}));
  }
  const latestRecoveryAudit=[...audits].reverse().find(a=>a.stage==="recover");
  if (task.recovery_transition_id!=null) {
    const match=audits.find(a=>a.event_id===task.recovery_transition_id&&a.stage==="recover"&&a.agent_id===task.agent_role);
    if (!match) issues.push(issue("recovery_transition_has_no_matching_audit",{eventId:task.recovery_transition_id}));
    else if (latestRecoveryAudit&&latestRecoveryAudit.event_id!==task.recovery_transition_id) {
      issues.push(issue("recovery_transition_does_not_match_latest_audit",{
        eventId:task.recovery_transition_id,latestEventId:latestRecoveryAudit.event_id
      }));
    }
  }
  if (RECOVERY_STATES.has(task.recovery_state)) {
    const latest=latestRecoveryAudit, expected=DECISION_BY_STATE[task.recovery_state];
    if (!latest) issues.push(issue("recovery_state_missing_audit_evidence",{recoveryState:task.recovery_state}));
    else if (!RECOVERY_DECISIONS.has(latest.decision)||latest.decision!==expected) {
      issues.push(issue("recovery_state_audit_decision_mismatch",{recoveryState:task.recovery_state,auditDecision:latest.decision}));
    }
  }
  const auditSnapshots = audits.map(audit => ({
    eventId: audit.event_id, taskId: audit.task_id, agentId: audit.agent_id,
    stage: audit.stage, decision: audit.decision, reasonCode: audit.reason_code,
    observedAt: audit.observed_at, createdAt: audit.created_at
  }));
  const taskSnapshot = {
    id: task.id,
    agentRole: task.agent_role,
    status: task.status,
    recoveryState: task.recovery_state,
    recoveryTransitionId: task.recovery_transition_id,
    leaseGeneration: task.lease_generation,
    leaseExpiresAt: task.lease_expires_at,
    nextAttemptAt: task.next_attempt_at
  };
  const fingerprintInput = JSON.stringify({
    schema: "agent-task-recovery-evidence:v2",
    task: taskSnapshot,
    effects: effectSnapshots,
    audits: auditSnapshots
  });
  return {
    verified:issues.length===0,taskId,effectCount:effects.length,auditCount:audits.length,
    issues,fingerprintInput
  };
}
