# Durable Recovery Evidence Fingerprint

The read-only recovery evidence verifier emits a deterministic fingerprint input using schema version `agent-task-recovery-evidence:v2`.

The fingerprint binds three evidence domains:

- The validated task snapshot: task ID, assigned agent role, legacy status, recovery state, atomic recovery transition marker, lease generation, lease expiry, and retry schedule.
- The side-effect journal snapshot and its ordered append-only event lineage.
- The normalized recovery audit receipts.

Lease credentials, task payloads, checkpoints, provider responses, and generated outputs are intentionally excluded. In particular, the opaque lease token must never be copied into the fingerprint input or returned by the inspection surface.

A change to any included task-state field must change the fingerprint input even when the resulting task remains structurally valid. The verifier remains read-only and does not persist or compare a digest; callers that persist or compare fingerprints must treat the schema version as part of the contract.

This is an additive evidence-contract change only. It does not apply a database migration, access remote D1, activate Queue or Cron, invoke providers, change secrets, or deploy a Worker.
