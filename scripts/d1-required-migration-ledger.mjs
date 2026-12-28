export const REQUIRED_MIGRATIONS = Object.freeze([
  "0001_create_image_jobs.sql",
  "0002_create_ai_budget_tables.sql",
  "0003_fix_budget_reservation_keys.sql",
  "0004_create_visual_execution_plan_reviews.sql",
  "0005_owner_companion_permission_storage.sql",
  "0006_durable_agent_task_recovery.sql",
  "0007_durable_agent_task_queue_inbox.sql",
  "0008_durable_agent_task_effect_journal.sql",
  "0009_durable_task_recovery_audit.sql",
  "0010_atomic_recovery_audit_transition.sql",
  "0011_durable_reconciliation_lease.sql",
  "0012_reconciliation_lease_lifecycle_audit.sql",
  "0013_reconciliation_effect_resolution_audit.sql",
  "0014_owner_reconciliation_approval_consumption.sql",
  "0015_owner_reconciliation_atomic_commit.sql",
  "0016_manual_resume_authorization.sql",
  "0017_manual_resume_audit_invariants.sql",
  "0018_owner_reconciliation_approval_expiry_invariant.sql",
  "0019_monotonic_queue_inbox_heartbeats.sql"
]);

export function hasCompleteMigrationLedger(ledger) {
  return Array.isArray(ledger) &&
    ledger.length === REQUIRED_MIGRATIONS.length &&
    ledger.every((name, index) => name === REQUIRED_MIGRATIONS[index]);
}
