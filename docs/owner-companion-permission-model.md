# Owner Companion Permission Model

**Status:** Permission contract defined; production D1 storage objects manually applied and verified; Wrangler migration-ledger reconciliation is pending; the authenticated read-only permission-status API is implemented in the current review branch. Permission writes, runtime enforcement, and settings UI are not enabled.
**Scope:** Owner Companion only. Customer permissions and specialist-agent autonomy remain separate.

## 1. Security defaults

- Owner Companion retains its existing read-only operational capabilities.
- Every write capability starts disabled.
- A UI toggle is only an owner grant; it is never proof of authentication.
- Every API and domain operation must enforce the grant on the server.
- Unknown capabilities, malformed permission records, missing records, and storage failures fail closed.
- Revoking a grant takes effect on the next authorization check; no long-lived permission cache may outlive the revocation policy.
- Enabling a permission never overrides an agent's own autonomy level or existing authorization rules.

## 2. Initial permission catalog

| Capability | Scope | Risk | Owner toggle default | Additional approval |
|---|---|---:|---:|---|
| `project_metadata_write` | Non-sensitive project metadata | Low | Off | Not required |
| `character_profile_write` | Character profile text and metadata | Low | Off | Not required |
| `content_draft_write` | Unpublished drafts only | Low | Off | Not required |
| `agent_task_create` | Add bounded task to queue | Medium | Off | Required per action |
| `agent_configuration_write` | Agent settings | High | Off | Required per action |
| `publishing_execute` | Publish/send externally | Critical | Off | Required per action |
| `budget_configuration_write` | Budgets and paid-provider settings | Critical | Off | Required per action |
| `security_configuration_write` | Secrets, access, and permissions | Critical | Off | Required per action |
| `production_change` | Deployments and production configuration | Critical | Off | Required per action |
| `customer_data_write` | Scoped customer-owned data | Critical | Off | Required per action |

The Companion cannot grant itself permissions. Only the authenticated owner settings flow may update the permission record.

## 3. Approval semantics

The owner toggle and action approval are separate controls:

1. The capability must be enabled in the owner's permission set.
2. The requested operation must be within the capability's exact scope.
3. For approval-gated capabilities, the owner must approve the specific action, target, and material parameters.
4. The server must re-check the grant and approval immediately before execution.
5. Approval is single-action and expires; it is not a standing authorization.
6. A changed target or changed material parameter invalidates the approval.

A permission grant does not authorize paid spending, publishing, security changes, production changes, or irreversible data operations by itself.

## 4. Audit requirements

Every permission change and every approval/action attempt must record, at minimum:

- event ID and UTC timestamp;
- authenticated actor identifier (stable internal owner ID, never raw email);
- event type and capability;
- previous and new grant state, where applicable;
- action target and a bounded, redacted parameter summary;
- approval ID and expiry, where applicable;
- outcome (allowed, denied, approved, executed, failed, revoked);
- correlation ID and source route.

Never write access tokens, secrets, raw credentials, or full sensitive customer payloads to the audit log.

## 5. Planned delivery sequence

### Stage 1 — Pure permission contracts
- Define a fixed allowlist of write capabilities.
- Default every grant to false.
- Reject unknown capability names and malformed grants.
- Keep per-action approval mandatory for high-risk operations.
- Add unit tests without changing runtime behavior.

### Stage 2 — Persistent owner settings and audit log
- [x] Add D1 migration for owner permission state and append-only audit events (`0005_owner_companion_permission_storage.sql`).
- [x] Add migration contract tests and run them in the Companion workflow.
- [x] Apply the migration SQL to production D1 after PR merge and explicit owner approval; tables, indexes, and append-only triggers were verified in the Cloudflare D1 Console.
- [ ] Reconcile the Wrangler D1 migration ledger from a trusted local or CI environment; do not create or edit `d1_migrations` manually.
- [ ] Implement transactional permission writes and append-only audit event insertion.
- [x] Add an authenticated read-only endpoint that reports all grants and treats missing rows as disabled.
- Do not store identity-provider email or credentials.
- Read and write settings only after Cloudflare Access owner verification.

### Stage 3 — Protected settings interface
- Add an owner-only settings page and API.
- Show each capability, scope, risk, default, and approval requirement.
- Require explicit save confirmation; provide immediate revoke.
- Do not expose settings data to unauthenticated requests.

### Stage 4 — Server-side enforcement
- Integrate checks into one low-risk operation at a time.
- Keep existing route authentication and agent-specific checks.
- Add per-action approval records for gated operations.
- Add audit logging and tests for allow, deny, revoke, expiry, replay, and failure paths.

### Stage 5 — Controlled rollout
- Keep all grants disabled during deployment and validation.
- Verify read-only behavior and audit completeness.
- Enable a low-risk permission only after owner confirmation.
- Do not enable paid providers, publishing, security, or production changes without separate explicit owner approval.

## 6. Current implementation boundary

The permission catalog and pure policy resolver define the fixed allowlist and fail-closed policy. Production D1 now contains the migration's two tables, four indexes, and two append-only audit triggers; no grant rows exist, so all capabilities remain disabled. The authenticated permissions-status route only reads persisted grants and never writes defaults or changes permissions. Wrangler migration-ledger reconciliation remains pending. No runtime route writes grants or audit events, and no action-enforcement route consumes these grants yet.
