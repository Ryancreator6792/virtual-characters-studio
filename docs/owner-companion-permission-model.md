# Owner Companion Permission Model

**Status:** Permission catalog and production storage are in place. The owner-only settings page now includes confirmation-gated per-capability controls and reports server-side write availability. The single-capability write API remains feature-disabled unless the Worker environment explicitly sets `OWNER_COMPANION_PERMISSION_WRITES_ENABLED=true`. No production permission grants are enabled.
**Scope:** Owner Companion only. Customer permissions and specialist-agent autonomy remain separate.

## 1. Security defaults
- Owner Companion retains its existing read-only operational capabilities.
- Every write capability starts disabled; missing rows mean disabled.
- Permission writes require Cloudflare Access owner verification and an explicit feature flag.
- A UI toggle is never proof of authentication; every operation must enforce grants server-side.
- Unknown capabilities, malformed records, revision conflicts, and storage failures fail closed.
- Revocation applies on the next authorization check; permission state must not be cached beyond the revocation policy.
- Enabling a permission never overrides an agent's autonomy level.
- Permission management never executes the underlying action.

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

The Companion cannot grant itself permissions. Only the authenticated owner flow may update the permission record.

## 3. Approval semantics
1. The capability must be enabled in the owner's permission set.
2. The operation must be within that capability's exact scope.
3. Approval-gated operations require owner approval for the specific action, target, and material parameters.
4. The server re-checks the grant and approval immediately before execution.
5. Approval is single-action and expires; changed targets or parameters invalidate it.

A permission grant never authorizes paid spending, publishing, security changes, production changes, or irreversible data operations by itself.

## 4. Permission write API
- `GET /api/companion/owner/permissions` returns the catalog and persisted grant state.
- `PUT /api/companion/owner/permissions` changes exactly one known capability.
- `GET /api/companion/owner/audit` returns a paginated, sanitized audit history; it never mutates audit records.
- `GET /api/companion/owner/audit-history` serves the protected read-only dashboard. It fetches the audit API using GET only; filters are explicitly limited to the currently loaded page.
- PUT requires `capability`, boolean `enabled`, and `expectedRevision`; unknown fields and capability names are rejected.
- Revision checks prevent stale updates and lost concurrent writes.
- The grant update and append-only audit insert are submitted together using D1 `batch()`; the audit insert is conditional on the exact revision and timestamp written by that request.
- Event IDs and actor identity are generated/resolved server-side; caller-supplied audit metadata is not trusted.
- Production writes remain disabled unless `OWNER_COMPANION_PERMISSION_WRITES_ENABLED=true` is deliberately configured.
- This endpoint changes a grant only. It never executes tasks, publishes, spends money, or changes production configuration.

## 5. Audit requirements
Each permission change records event ID, UTC timestamp, stable internal owner actor ID, event type, capability, previous and new grant state, outcome, correlation ID, and source route. Never store access tokens, secrets, raw credentials, or sensitive customer payloads.

## 6. Read-only audit history API
- Owner identity is verified before any D1 query.
- The endpoint uses keyset pagination ordered by `created_at` and `event_id`, with a maximum page size of 50.
- Only operational audit fields are returned. Target identifiers, parameter summaries, approval IDs, credentials, and customer payloads are omitted.
- Invalid cursors, malformed stored rows, and D1 failures fail closed; responses are never cached.
- The route performs SELECT-only access and cannot update or delete append-only audit records.

## 7. Delivery sequence
### Stage 1 — Pure permission contracts
- [x] Fixed capability allowlist; all grants default false.
- [x] Unknown capabilities and malformed grants rejected.
- [x] Per-action approval retained for high-risk operations.

### Stage 2 — Persistent owner settings and audit log
- [x] Production D1 permission and append-only audit storage applied and verified.
- [ ] Reconcile Wrangler migration ledger from a trusted local or CI environment; never create/edit `d1_migrations` manually.
- [x] Authenticated read-only permission status API.
- [x] Feature-gated single-capability write API with revision checks and paired audit insertion.
- [x] Owner-authenticated, read-only, paginated audit history API.
- [x] Validate grant-plus-audit batch commit and rollback behavior against local Miniflare D1, using the same SQLite engine as production.
- [ ] Repeat the batch integration test against a dedicated non-production remote D1 database before enabling the production feature flag.

### Stage 3 — Protected settings interface
- [x] Owner-only settings page; show scope, risk, default state, and approval policy.
- [x] Owner-only read-only audit history dashboard with safe event rendering, page navigation, and current-page filters.
- [ ] Explicit save confirmation and immediate revoke; deliberately not present in the read-only first release.
- [x] No unauthenticated settings exposure; page is served under the existing Cloudflare Access-protected owner path.

### Stage 4 — Server-side enforcement
- [ ] Integrate checks into one low-risk operation at a time.
- [ ] Add per-action approval records for gated operations.
- [ ] Test allow, deny, revoke, expiry, replay, and failure paths.

### Stage 5 — Controlled rollout
- [x] Keep all grants disabled during development and deployment.
- [ ] Verify read-only behavior and audit completeness.
- [ ] Enable a low-risk permission only after separate owner confirmation.
- [ ] Keep paid, publishing, security, and production actions behind separate explicit approvals.
