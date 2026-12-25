# Virtual Characters Studio
## System Architecture

### 1. Core Principles
- Cloud-first architecture
- Multi-model AI support
- Provider-independent design
- Modular and extensible system
- Economic resource management
- Human approval for sensitive actions
- **Resilience and fault tolerance by design:** temporary power, internet, browser, device, provider, or infrastructure failures must not silently destroy accepted work or corrupt durable state.
- **Durable execution:** long-running work belongs to server-side job orchestration, not to an open browser tab or a continuously connected client.
- **Recoverability over false success:** every operation must expose a verifiable state; uncertain outcomes must be reconciled before retrying side effects.

### 2. Core Components
- Central Orchestrator
- AI Gateway
- Provider Adapters
- Agent Management
- Durable Task Queue
- Workflow Engine
- Database
- Asset Storage
- Publishing System
- Analytics and Cost Monitoring
- Job Recovery and Reconciliation
- Health, Heartbeat, and Observability Services

### 3. AI Provider Categories
- Language Models
- Image Generation Models
- Video Generation Models
- Audio and Voice Models
- Research and Search Models
- Other future AI capabilities

### 4. Provider Integration
Each provider must connect through an independent adapter.

The core system must not depend on one specific AI provider.

New providers should be addable without redesigning the core.

Provider failures, timeouts, rate limits, and temporary outages must be handled through bounded retries, circuit breakers, provider health tracking, and approved fallback adapters. A fallback must preserve the task's constraints, data handling rules, quality requirements, and budget limits. Never silently switch to a paid provider or exceed an approved cost ceiling.

### 5. Security
- API keys stored as Cloudflare Secrets
- No credentials in GitHub
- Controlled permissions
- Cost limits and usage monitoring
- Fail-closed authorization during identity or permission uncertainty
- Idempotent, auditable handling of sensitive operations
- Backups and recovery procedures protected against unauthorized access

### 6. Execution Strategy
- Tasks assigned by the central orchestrator
- Agents execute specialized tasks
- Results stored and tracked
- Quality control before approval
- Human approval before sensitive publishing or spending
- Every accepted long-running task receives a durable task ID and persisted state.
- The server, not the browser, owns execution lifecycle and recovery.
- Task progress and checkpoints are persisted so work can resume after Worker restarts, client disconnects, or temporary infrastructure outages.
- Task state transitions are explicit, validated, and auditable; never infer completion from a lost connection or a missing response.
- Retries are bounded and use exponential backoff with jitter. Retryable and non-retryable failures are classified.
- Every retryable side effect uses an idempotency key or an equivalent deduplication mechanism. Where a provider's outcome is uncertain, reconcile provider/job state before submitting again.
- Long-running tasks use leases or equivalent ownership/heartbeat controls to detect abandoned workers and safely reassign eligible work.
- Poison or repeatedly failing jobs move to a dead-letter/quarantine state with diagnostics; they must not retry forever.
- Cancellation is explicit and stateful. A disconnected client does not mean the user cancelled the task.
- Partial outputs are versioned and retained according to the task's recovery policy; only validated outputs become final results.
- The client reconnects and retrieves authoritative task state from the server rather than assuming its local view is current.

### 7. Infrastructure
- Cloudflare Workers
- Cloudflare D1
- Cloudflare R2
- Cloudflare Queues (planned)
- Durable Objects or equivalent coordination primitives when justified by workload
- Public GitHub source repository (owner-controlled; never store credentials or secrets in repository content)

### 8. Resilience and Fault-Tolerance Requirements

#### 8.1 Power, internet, and client disconnection
- A power outage, mobile network drop, Wi-Fi interruption, browser refresh, tab closure, device sleep, or temporary client shutdown must not terminate a task that the server has already accepted.
- The UI must clearly distinguish: locally saved, submission pending, accepted by server, queued, running, checkpointed, retrying, awaiting approval, completed, failed, and cancelled.
- Before server acknowledgement, client-created input must be protected by reliable local draft persistence where feasible. Use browser storage such as IndexedDB for recoverable drafts and an explicit synchronization queue; do not treat local storage as the authoritative record.
- When connectivity returns, the client must safely synchronize pending submissions using stable request/idempotency identifiers, then refresh the server's authoritative task state.
- If the client device loses power before an unsynchronized draft reaches the server, the UI must communicate that limitation honestly; do not display it as a server-accepted task.

#### 8.2 Durable jobs and checkpoints
- Persist task definitions, ownership, input references, execution state, retry count, timestamps, checkpoint references, and output references in durable storage.
- Store large inputs, intermediate artifacts, and outputs in durable object storage; keep database records as the authoritative metadata and state index.
- Break long workflows into resumable stages with explicit inputs, outputs, and completion criteria.
- Commit each stage's result and next state atomically where possible. Use transactional outbox/inbox or equivalent patterns when coordinating database state and queue messages.
- Queue delivery is assumed to be at-least-once, not exactly-once. Consumers must be idempotent and deduplicate deliveries.
- A queue acknowledgement must happen only after the relevant durable state transition has safely committed.
- On startup or scheduled recovery, scan for expired leases, interrupted stages, and eligible retry work; recover without creating duplicate outputs or charges.

#### 8.3 External side effects and cost protection
- Never blindly repeat image/video/audio generation, payment, publishing, email, or other external side effects after a timeout or lost response.
- Persist an operation intent and idempotency key before dispatch when supported. Record provider request identifiers and reconcile final provider state.
- If the provider cannot guarantee idempotency, use a reconciliation/manual-review state when the result is ambiguous; do not automatically submit a duplicate paid request.
- Enforce per-task, per-project, and global budgets across retries and failover. Retries must not bypass cost reservations or limits.
- Publishing and external communication remain approval-gated even after automatic recovery.

#### 8.4 Failure isolation and graceful degradation
- Isolate independent jobs, tenants, providers, and workflow stages so one failure cannot cascade across unrelated work.
- Use timeouts, bounded concurrency, rate limits, circuit breakers, bulkheads, and backpressure.
- When a provider, queue, database, or storage service is unavailable, preserve accepted work and move it to a safe waiting/retry state rather than losing it.
- Read-only status and recovery information should remain available where dependencies permit; unavailable features must be clearly marked rather than appearing successful.
- Avoid a single browser session, Worker instance, provider, or queue consumer becoming the only holder of task state.

#### 8.5 Data integrity, backup, and disaster recovery
- Use atomic database transactions/batches for related state and audit changes.
- Apply schema changes through reviewed, versioned migrations with preflight, backup/restore planning, and postflight verification.
- Define and test backup retention, recovery point objective (RPO), and recovery time objective (RTO) for critical data before commercial launch.
- Verify backup integrity and perform periodic restore drills; a backup that has never been restored is not a proven recovery mechanism.
- Use checksums, content length, and immutable/versioned object references for important uploaded and generated assets.
- Interrupted uploads must be resumable or safely restartable without exposing incomplete assets as final outputs.

#### 8.6 Observability and user communication
- Every task has a stable correlation ID and a traceable event history.
- Monitor queue age/depth, task duration, retry counts, expired leases, provider errors, dead-letter volume, storage failures, and recovery outcomes.
- Alert on stuck work, repeated failures, unusual cost, data-integrity violations, and recovery backlog.
- Tell users what happened, what was preserved, what is retrying, and whether any action is required. Never claim work was saved, resumed, completed, or charged unless verified.
- Provide a task history and a safe way to retry, resume, or cancel according to task state and permissions.

#### 8.7 Required resilience testing
Before a capability is considered production-ready, test at minimum:
- Client disconnect and reconnect during submission and execution.
- Browser refresh, tab close, device sleep, and simulated client restart.
- Worker restart or interruption between workflow stages.
- Queue duplicate delivery, delayed delivery, and temporary queue outage.
- Database timeout and transaction rollback.
- R2 upload interruption, checksum mismatch, and recovery.
- Provider timeout both before and after the provider may have accepted a request.
- Retry exhaustion, dead-letter handling, and manual recovery.
- Concurrent workers attempting to claim the same task.
- Backup restoration and integrity verification.
- Cost reservation and idempotency under retry/failover.
- Approval-gated actions remaining blocked during recovery.

### 9. Delivery and Acceptance Policy
Resilience is a cross-cutting platform requirement, not a later optional enhancement. It must be included in architecture, data models, APIs, queue consumers, UI states, tests, and operational runbooks from the beginning.

No long-running or revenue-critical capability is commercially ready until its interruption, retry, idempotency, recovery, and data-integrity behavior has been tested and documented. Prioritize critical workflows by risk and value, but do not bypass these acceptance requirements.

### 10. Operational Principle
**Assume every network connection can disappear, every process can restart, every provider can time out, and every message can be delivered more than once. Preserve durable state, make recovery deterministic, and never turn uncertainty into duplicate work, lost data, or unapproved spending.**

### 11. Ownership-First Strategic Direction

Virtual Characters Studio (VCS) is intended to become a scalable international AI ecosystem, not merely a website containing a collection of third-party AI tools.

The platform must own and control the product systems it creates: its application code, agent definitions and orchestration, workflows, content pipelines, user experience, data models, permission model, evaluation processes, and business logic.

The governing strategy is **Ownership-First and Provider-Independent**:
- Maximize ownership and control of VCS-created intellectual property and platform capabilities.
- Minimize dependence on external AI providers and proprietary third-party services.
- Use external providers as replaceable infrastructure adapters where they provide a justified capability, quality, or cost advantage.
- Preserve the ability to change providers, self-host eligible models, or use open-weight models where technically, legally, and economically appropriate.
- Never confuse using a third-party model or tool with owning that model or tool.

### 12. VCS Ownership Boundaries

VCS should own and maintain:
- Application source code, product interfaces, and platform-specific business logic.
- Original agent specifications, role definitions, VCS-authored prompts, orchestration logic, tool contracts, and permission boundaries.
- Original workflows, content-production pipelines, evaluation criteria, and quality-control processes.
- Original characters, personas, brand assets, and platform-created content, subject to applicable contributor, customer, and third-party rights.
- Platform data schemas, metadata, customer records, audit records, and export/backup mechanisms, subject to privacy and data-protection obligations.
- Marketplace rules, subscription logic, service packaging, and platform operating policies.

External dependencies must not become the sole owner or permanent gatekeeper of VCS workflows, agent identity, content assets, user relationships, or core business logic.

Ownership does not mean claiming rights over third-party models, APIs, libraries, datasets, or tools. Their licenses, terms, attribution requirements, and usage restrictions must be reviewed and respected.

### 13. Provider Independence and Model Routing

Every external AI capability must be integrated through a documented, versioned adapter contract. Adapter categories may include language and reasoning, image, video, audio and speech, research and retrieval, embedding, ranking, and moderation services.

Requirements:
- The core platform must not depend on one provider-specific API shape.
- Provider-specific code must remain behind adapters.
- Model routing must account for task capability, quality, latency, availability, privacy, and cost policies.
- Provider switching must not require rewriting VCS agents or product workflows.
- Provider failures must have defined fallback or graceful-degradation behavior.
- A fallback must preserve the task's constraints, data-handling rules, quality requirements, and budget limits.
- Self-hosted and open-weight models may be evaluated where licensing, infrastructure, security, quality, and total cost make them viable.
- No paid provider, model, or usage tier may be activated without the required owner approval and enforceable budget controls.

### 14. Data, Content, and Portability

- VCS-owned records must use documented, versioned schemas.
- Content and assets should be stored in formats that support export and migration where practical.
- Keep source assets, generated outputs, metadata, provenance, and rights information distinguishable.
- Provide backup, restore, and export strategies before platform dependence becomes difficult to reverse.
- Avoid storing the only copy of critical content or operational state inside a third-party provider.
- Define retention, deletion, privacy, and customer data portability policies as the product matures.

### 15. Ownership-First Delivery Sequence

1. **Foundation and Infrastructure:** identity, security, database integrity, deployment controls, observability, cost controls, backups, and provider-independent contracts.
2. **Core Platform:** shared services, user and tenant boundaries, agent runtime, orchestration, workflow engine, permissions, and data/asset portability.
3. **Product Ecosystem:** character creation, owned content pipelines, story and video production, voice and localization, and user-facing AI experiences.
4. **Business Ecosystem:** marketplace, subscriptions, billing, creator and business services, and distribution.
5. **Scale and Internationalization:** capacity validation, resilience, multilingual experience, compliance, and staged international launch.

The platform must not rush into broad product development while critical foundation risks remain unresolved. Infrastructure must remain proportional to validated needs: build for scalable growth without speculative overengineering.
