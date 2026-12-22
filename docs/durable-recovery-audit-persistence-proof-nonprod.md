# Durable Recovery Audit Persistence Proof — Nonprod

This manually dispatched, protected workflow writes exactly four deterministic synthetic audit rows to the pinned dedicated Nonprod D1 only.

- Account: `VCS Non-Production Lab`
- Account ID: `a1e4daaab4f7530b73066d440323d390`
- Database: `vcs-durable-recovery-audit-proof-nonprod`
- Database UUID: `f0c1976f-c4ac-4fc9-bd74-20450c85b465`
- Required GitHub Environment: `vcs-durable-recovery-audit-proof-nonprod`

The script verifies exact database identity and the four known synthetic baseline task IDs before writing. It inserts four fixed, deterministic audit events referencing only those fixtures. A repeat run is read-only if and only if the exact four expected rows are already present; a partial or unexpected state fails closed without further writes.

Post-write checks read back every field, confirm the four baseline task rows are unchanged, verify append-only triggers exist, and run a foreign-key check.

The workflow is manual-only, restricted to the main branch, and protected by the named GitHub Environment. It does not call recovery coordination or execution code and has no Worker deployment, Queue, Cron, R2, AI, provider, publishing, Production, or paid-operation step. The four audit rows are intentionally retained as synthetic proof records; no delete or cleanup is attempted because the audit table is append-only.

The workflow requires the existing protected Environment secret `CLOUDFLARE_DURABLE_RECOVERY_AUDIT_PROOF_TOKEN`. Never paste the token into source or chat.
