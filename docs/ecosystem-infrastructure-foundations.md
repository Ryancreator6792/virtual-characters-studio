# VCS Ecosystem Infrastructure Foundations

**Status:** Planned infrastructure work; this document does not mean any listed capability is implemented, connected, deployed, or commercially available.
**Planning horizon:** Begin in Phase 0 (December 2026–January 2027), establish contracts in Phase 1 (January–February 2027), then implement product capabilities in their approved delivery phases.
**Architecture rule:** Build shared, VCS-owned domain services and workflow contracts. External AI, social, payment, blockchain, hosting, and media providers are replaceable adapters, never the owners of VCS business logic.

## 1. Purpose

Prepare the infrastructure needed for VCS to become an international AI ecosystem spanning content production, social operations, multilingual media localization, creator commerce, AI assets, websites and applications, and autonomous but governed agents.

Infrastructure must be built before dependent product features. Product tracks may ship in stages; the shared foundations must avoid isolated implementations, duplicated identity/permission logic, provider lock-in, and unsafe cross-product data access.

## 2. Shared platform foundations

### 2.1 Identity, tenancy, localization, and access
- Stable user, organization, workspace, team, creator, customer, and service-agent identities.
- Tenant and workspace isolation across data, assets, jobs, connected accounts, catalog entries, billing, and analytics.
- Role- and attribute-based permissions, scoped delegated grants, least privilege, approval policies, revocation, and append-only audit history.
- Locale, timezone, currency, language preference, accessibility, and regional policy metadata as first-class settings.
- Consent and preference records for communication, media/voice use, data processing, and connected-account access.

### 2.2 Durable workflow and agent execution
- Shared workflow definitions, versioned stage contracts, durable task identity, checkpoints, resumability, cancellation, leases, deduplication, bounded retries, dead-letter handling, and reconciliation.
- Event contracts and transactional inbox/outbox patterns for cross-service workflows.
- Agent capability registry, tool contracts, policy enforcement, sandbox boundaries, evaluation, versioning, approval gates, and traceable execution.
- Human approval for publishing, external outreach, spending, payouts, destructive changes, and other sensitive actions.
- No browser-session-dependent execution and no unbounded autonomous loops.

### 2.3 AI and media capability platform
- Provider-independent adapters for language, image, video, speech recognition, translation, diarization, voice generation, audio separation, lip-sync, research, and code generation.
- Capability registry and evaluation harness for quality, latency, cost, availability, data handling, and policy compatibility.
- Shared media intake and processing pipeline: secure/resumable upload, validation, checksums, metadata, versioning, derived assets, provenance, retention, and controlled delivery.
- Media job stages with durable intermediate artifacts, progress, cancellation, cost reservation, quality checks, and human review.
- Character, speaker, voice-profile, and brand-identity records with explicit consent, permitted-use scope, licensing, and revocation.
- No assumption that every model/provider supports every language, format, or quality tier.

### 2.4 Billing, metering, and economic controls
- Canonical product/plan/entitlement model shared by subscriptions, credits, metered jobs, enterprise plans, and marketplace purchases.
- Usage ledger with immutable usage events, reservations, settlement, refunds/adjustments, per-tenant attribution, quotas, and global/project limits.
- Pricing rules and invoice records separated from payment-provider integrations.
- Idempotent payment intents and webhook/event reconciliation; no duplicate charges or fulfillment on retries.
- Cost attribution across AI inference, media processing, storage, bandwidth/egress, connected services, and support.
- Separate GMV, gross platform revenue, refunds, provider costs, and net margin reporting.

## 3. Marketplace and creator-commerce foundations

### 3.1 Catalog and asset model
- Extensible catalog supporting AI characters and agents, skills, workflows, prompts/templates, images, portraits, audio, music, video, scripts, stories, films, series, production assets, websites, application packages, and other approved digital goods.
- Canonical listing, seller, version, price, availability, localization, metadata, preview, delivery, and moderation records.
- Search, taxonomy, tags, collections, ranking signals, recommendations, and creator storefront contracts.
- Asset provenance, source references, checksums, version history, and delivery entitlements.

### 3.2 Rights, licensing, and trust
- Separate creator ownership claims from buyer licenses and platform distribution rights.
- Machine-readable license terms: personal/commercial use, modification, derivative works, redistribution, resale, territory, duration, exclusivity, attribution, and permitted channels.
- Rights/consent declarations for source media, music, likeness, voice, code, datasets, and AI-generated assets where applicable.
- Provenance, infringement reporting, takedown, appeals, moderation, seller verification where required, fraud controls, reviews, disputes, refunds, and transaction audit trails.
- Jurisdiction-aware policy and legal review before enabling restricted categories or cross-border distribution.

### 3.3 Commerce, wallet, payments, and payouts
- Payment-provider abstraction supporting eligible fiat payment methods and, only after legal/compliance review, approved blockchain networks and digital assets.
- Non-custodial wallet connection architecture: wallet authentication/signature verification and transaction confirmation; VCS must never request or store a user's seed phrase or private key.
- Chain/network/token allowlists, transaction monitoring, confirmation/finality rules, replay protection, idempotency, exchange-rate/fee disclosure where relevant, and reconciliation.
- Order, payment intent, escrow/hold where legally and technically appropriate, entitlement fulfillment, refunds, seller balance, commission, payout eligibility, and settlement ledger.
- Seller payout adapters, country eligibility, tax/compliance records, sanctions screening where required, and dispute/chargeback handling.
- Crypto support is not a prerequisite for the initial marketplace data model; it is a replaceable payment rail and must not dictate catalog or commerce logic.

## 4. Social operations and autonomous marketing foundations

### 4.1 Connected social accounts
- OAuth connection lifecycle, encrypted token storage, scope registry, account ownership/authorization records, token rotation, revocation, and audit.
- Per-platform connector capability matrix covering account types, scopes, supported formats/actions, analytics fields, rate limits, review requirements, and policy constraints.
- No scraping or simulated API support where official APIs do not grant the required access.

### 4.2 Publishing and analytics
- Canonical content item, campaign, channel, schedule, timezone, publication attempt, remote post ID, status, and analytics snapshot models.
- Durable scheduling, preflight validation, approval gates, idempotency, publish-state reconciliation, safe retry, and per-account rate limiting.
- Analytics provenance: distinguish provider-supplied metrics from VCS-derived estimates and record collection timestamps.
- Performance attribution linking campaigns, content variants, audience segments, and measurable outcomes where supported.

### 4.3 Governed marketing-agent system
- CRM-lite lead, organization, contact, source, consent/legal basis, qualification, opportunity, interaction, suppression, and campaign records.
- Research and segmentation workflows with source provenance and freshness.
- Agent policies for permitted channels, approved message templates, contact frequency, quiet hours, opt-outs, regional rules, and human escalation.
- Outreach must be permission-aware and compliant; no indiscriminate scraping, spam, deceptive identity, or uncontrolled bulk messaging.
- Campaign budgets, cost-per-lead/customer attribution, conversion tracking, experiments, and stop conditions.
- VCS self-marketing agents must operate under the same governance, audit, budget, and approval controls as customer-facing agents.

## 5. Multilingual onboarding and customer assistance foundations

- Shared conversation/session service with user identity, preferred language, locale, timezone, accessibility preferences, and context boundaries.
- Agent presentation contract for avatar/voice/text, welcome state, interruption, handoff, and graceful fallback to a conventional interface.
- Product capability registry and permission-aware help knowledge so the guide can explain only features actually available to that user.
- Guided tours, contextual onboarding, user goals, recommendation records, feedback, and onboarding completion analytics.
- Sales-assistance boundaries: transparent AI identity, no fabricated promises, clear pricing/terms, consent-aware follow-up, and human escalation.
- Speech input/output and voice selection through replaceable adapters; no voice cloning or impersonation without required rights and consent.

## 6. Website and application creation foundations

- Isolated project/workspace model for generated source, assets, dependencies, build artifacts, previews, deployments, and versions.
- Sandboxed build/test execution with resource, network, filesystem, time, and concurrency limits.
- Secure secrets management; generated projects must not inherit platform secrets or production credentials.
- Dependency and license scanning, static analysis, vulnerability checks, test execution, artifact provenance, and reproducible build metadata.
- Preview isolation, deployment approval, domain/DNS ownership verification, rollback, logs, quotas, and per-project cost attribution.
- Hosting and deployment provider adapters; VCS retains project metadata, workflow, permission, and lifecycle logic.

## 7. Cross-cutting reliability, security, and operations
- Consistent API versioning, event schemas, service contracts, idempotency conventions, error taxonomy, and compatibility policy.
- Data classification, encryption, retention, export/deletion, regional obligations, backup/restore, and disaster-recovery objectives.
- Rate limiting, abuse detection, tenant isolation tests, threat modeling, security review, and incident response.
- Observability across workflow, agent, media, social, commerce, wallet, billing, and marketing operations.
- Feature flags and staged rollout; disabled integrations remain unavailable rather than appearing operational.
- Provider outage and failover must preserve policy, quality, privacy, and approved budgets.
- Explicit acceptance tests for duplicate events, interrupted jobs, ambiguous external outcomes, permission revocation, cost exhaustion, and recovery.

## 8. Phased infrastructure delivery

### Phase 0 — Reliability and foundational primitives (December 2026–January 2027)
- Continue durable Queue, inbox/outbox, idempotency, leases, bounded retry, reconciliation, and isolated Nonprod validation.
- Define canonical identity/tenant boundaries, event conventions, audit requirements, and shared workflow contracts.
- Define asset/media metadata, resumable processing stages, provider adapter contract, and cost reservation requirements.
- Write threat models for credentials, external side effects, agent tools, and tenant isolation.
- No Production activation or live external automation without separate explicit owner approval.

### Phase 1 — Domain contracts and architecture (January–February 2027)
- Specify and review shared domain models and APIs for media assets, AI capabilities, usage ledger, billing entitlements, connected social accounts, content publication, dubbing projects, and marketplace catalog/orders/rights.
- Specify wallet/payment/payout adapters and non-custodial wallet security model; legal/compliance feasibility review before implementation or activation.
- Specify CRM/lead/consent and governed outreach contracts.
- Specify multilingual conversation/onboarding and capability-aware assistant contracts.
- Specify sandboxed website/app project and build contracts.
- Produce data-flow diagrams, permission matrices, threat models, retention rules, cost models, and contract tests.

### Phase 2 — Product-enabling foundations (February–April 2027)
- Implement shared asset/media pipeline and provider evaluation/usage attribution required by Content Factory and Dubbing.
- Implement social OAuth/token lifecycle, connector capability registry, publication state machine, and analytics ingestion foundations.
- Implement initial billing/entitlement/metering services needed for controlled paid products.
- Implement marketplace catalog, creator identity/storefront, rights/license, order, and commission ledgers behind disabled feature flags.
- Implement multilingual onboarding session and capability registry foundations.
- Keep wallet rails, autonomous outreach, and generated-code deployment disabled until their security/compliance acceptance gates pass.

### Phase 3 — Commercial and ecosystem hardening (April–June 2027)
- Verify cross-tenant isolation, billing accuracy, usage/cost attribution, media recovery, publication reconciliation, audit coverage, and disaster recovery.
- Validate marketplace rights, moderation, refunds, seller eligibility, and payment/payout operations in approved test environments.
- Complete wallet threat model and legal/compliance review before any supported network/token activation.
- Validate onboarding accuracy, language fallback, accessibility, and human handoff.
- Validate marketing-agent consent, suppression, rate limits, attribution, and human escalation before external outreach.
- Validate generated-site/app sandbox, dependency scanning, secrets isolation, preview/deployment approvals, and rollback before customer deployment.

### Post-launch expansion
- Add marketplace categories and international seller/buyer coverage incrementally.
- Activate approved crypto rails only where jurisdiction, provider, custody model, and compliance controls are validated.
- Expand social connectors and autonomous operations according to official API capabilities and customer permissions.
- Expand dubbing languages, speaker consistency, expressive voices, and optional lip-sync based on benchmark evidence.
- Expand AI website/app generation, deployment providers, and agent-led growth only after security and operational gates pass.

## 9. Explicit non-goals and safety boundaries
- This roadmap does not authorize live payment processing, wallet transactions, social publishing, external outreach, customer-data access, Production deployments, or paid-provider activation.
- VCS does not custody wallet private keys or seed phrases.
- No marketplace listing is assumed to be legally sellable merely because it can be uploaded or generated.
- No unrestricted access to social accounts is promised; capabilities depend on official APIs, granted scopes, and platform policies.
- No agent may bypass user permissions, budgets, approval gates, consent, or audit logging.
- A foundation is complete only after implementation, tests, security review appropriate to risk, operational verification, and owner confirmation.
