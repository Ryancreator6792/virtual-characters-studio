# Durable Recovery Audit Persistence Proof — Nonprod

Manual-only protected workflow, pinned to:
- Account: VCS Non-Production Lab
- Account ID: a1e4daaab4f7530b73066d440323d390
- Database: vcs-durable-recovery-audit-proof-nonprod
- Database UUID: f0c1976f-c4ac-4fc9-bd74-20450c85b465
- GitHub Environment: vcs-durable-recovery-audit-proof-nonprod

The script verifies the exact database and four known synthetic baseline task IDs before inserting exactly four deterministic synthetic audit rows. It reads every field back, confirms baseline task rows are unchanged, checks append-only triggers and foreign-key integrity. A repeat is read-only only if the exact expected rows already exist; partial or unexpected state fails closed.

No Worker deployment, recovery coordinator/executor, Queue, Cron, R2, AI, provider, publishing, Production, or paid operation is invoked. The audit fixtures remain because the table is append-only. The workflow uses the existing protected Environment secret CLOUDFLARE_DURABLE_RECOVERY_AUDIT_PROOF_TOKEN; never paste it into chat or source.
