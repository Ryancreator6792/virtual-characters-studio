# VCS Strategic Product & Delivery Roadmap

**Planning horizon:** December 2026 – June 2027 commercial-readiness target  
**Status:** Strategic roadmap; planned capabilities are not implemented or released merely by appearing here.  
**Ownership principle:** VCS owns product logic, agent definitions, orchestration, workflows, user experience, data models, permissions, evaluation, quality gates, and business rules. External AI and social platforms are replaceable integrations behind controlled adapters.

## 1. Product direction

VCS is being built as an international AI content and media production ecosystem, not a collection of disconnected AI tools. Two major revenue-generating product lines are now explicit roadmap priorities:

1. **VCS Content Factory & Social Media Automation** — research, plan, create, review, schedule, publish, monitor, and optimize content across connected social accounts.
2. **VCS Multilingual Dubbing Studio** — transform rights-cleared video and audio into localized, character-consistent dubbed productions with reviewable, professional workflows.

Both products depend on a secure shared platform foundation: durable orchestration, resumable jobs, asset storage, provider adapters, tenant isolation, permissions, auditability, budgets, and observability.

## 2. Strategic product tracks

### Track A — Content Factory & Social Media Automation

**Product goal:** A unified workspace where creators, brands, and agencies can manage content operations across multiple channels, from research and production through approved publishing and performance analysis.

Planned capabilities:

- **Research and planning:** audience and topic research, trend/competitor analysis where permitted, campaign briefs, content pillars, calendars, and platform-specific recommendations.
- **Content production:** scripts, captions, posts, ad copy, images, short-form video assets, variants, subtitles, and localized versions using VCS-owned workflows and specialized agents.
- **Repurposing:** transform one approved source asset into channel-specific formats, lengths, captions, aspect ratios, and language variants.
- **Editorial workflow:** drafts, version history, review comments, quality/safety checks, brand voice rules, approval gates, and reusable templates.
- **Social account connections:** OAuth-based account linking through official platform APIs and permissions; encrypted token handling, revocation, scope visibility, and per-account access controls.
- **Scheduling and publishing:** timezone-aware calendars, scheduled jobs, preflight checks, approval requirements, idempotency, publish-state reconciliation, and safe retry handling.
- **Account operations:** supported publishing, comments/inbox or moderation workflows, and account actions only where the relevant platform API and granted scopes explicitly allow them.
- **Analytics:** collect available platform metrics, campaign and content comparisons, audience/engagement trends, and exportable reports; clearly distinguish platform-provided metrics from VCS-derived estimates.
- **Optimization loop:** use measured outcomes to recommend experiments and improve future plans; autonomous changes or publishing remain constrained by owner/customer permissions and approval settings.
- **Agency and multi-brand operations:** workspaces, client separation, role-based access, reusable brand kits, account groups, and audit trails.

**Integration rule:** Do not promise unrestricted access to every social network. Each connector must document supported account types, API scopes, publishing formats, analytics fields, rate limits, review requirements, and platform policy constraints. Unsupported actions must be clearly unavailable rather than simulated.

### Track B — Multilingual Dubbing Studio

**Product goal:** A professional, resumable localization workflow for rights-cleared films and videos, with natural multilingual dialogue and consistent character voice identity.

Planned capabilities:

1. Media intake, format validation, rights/consent declarations, asset checksums, and secure project storage.
2. Audio extraction, speech recognition, transcript editing, timestamps, and language detection.
3. Speaker diarization and character-to-speaker mapping, with human correction when confidence is low.
4. Context-aware translation and localization, including terminology glossaries, names, tone, cultural adaptation, and dialogue-length constraints.
5. Voice casting per character and target language, with reusable voice profiles and explicit consent/licensing controls for cloned or identifiable voices.
6. Expressive speech generation with controllable pronunciation, pacing, emotion, pauses, and consistency across episodes or scenes.
7. Dialogue timing and synchronization to the original scene; optional lip-sync processing where technically and commercially viable.
8. Audio post-production: dialogue alignment, mixing, loudness control, music/effects handling, and export.
9. Subtitles and translated transcripts aligned with final audio.
10. Human review, side-by-side comparison, per-line retakes, pronunciation corrections, quality scoring, and version history.
11. Batch and long-form processing with checkpoints, resumability, cost estimates, and clear progress reporting.

**Quality and rights rule:** The studio must not imply that every input can be perfectly dubbed or that lip-sync is guaranteed. Quality depends on source audio, languages, speakers, media rights, and provider capability. Users must have appropriate rights to the source material and authorization for any real-person voice cloning or imitation. Provide review and correction paths.

### Track C — Shared AI Media Platform

Shared infrastructure and product services used by both tracks:

- VCS-owned workflow engine, agent orchestration, task state machine, and durable queue processing.
- Provider-independent adapters for language, research, image, video, speech recognition, translation, voice generation, audio separation, lip-sync, and analytics capabilities.
- Capability registry and evaluation harness to compare provider quality, latency, availability, policy fit, and cost before routing.
- Asset pipeline with secure upload, resumable transfer, metadata, checksums, versioning, retention, and controlled delivery.
- Tenant/workspace isolation, role-based permissions, secret/token protection, audit events, approval gates, and data export/deletion controls.
- Budget reservations, per-project usage limits, cost estimates, usage attribution, and safeguards against duplicate paid operations.
- Observability for queue age, stage duration, retries, provider failures, publishing outcomes, media processing, and cost.
- Reusable character identity and voice identity services, subject to consent, rights, and platform policy.

### Track D — Creator Economy & Media Marketplace

**Product goal:** A multi-vendor international marketplace where VCS and independent creators can create, list, license, sell, rent, subscribe to, and distribute authorized digital creative assets and media. This expands the existing character marketplace into a broader creator-commerce ecosystem.

Planned marketplace domains:

- **Character Marketplace:** AI characters, customizable character packages, approved personas, skills, behavior packs, and character-related assets.
- **Digital Content Marketplace:** licensed images, videos, short-form clips, advertising creatives, scripts, stories, storyboards, templates, production assets, and creator bundles.
- **Film & Series Marketplace:** creator-owned short films, feature-length productions, episodic series, pilots, and serialized story worlds, with listings for purchase, rental, subscription, or explicitly licensed access.
- **Creator storefronts:** public creator profiles, portfolios, product catalogs, pricing, offers, customer orders, sales analytics, and optional professional storefront tiers.
- **Creation-to-commerce workflow:** connect VCS character, content, video, Content Factory, and Dubbing Studio workflows to creator listings, so creators can produce, package, review, license, and offer works without leaving the ecosystem.
- **Distribution preparation:** downloadable and platform-ready exports, metadata, captions, subtitles, and format variants. Direct social publishing is available only through supported official APIs and granted scopes.
- **Marketplace discovery:** search, categories, collections, recommendations, verified creator signals, reviews, and transparent product/version information.
- **Commerce operations:** catalog, orders, entitlements, payment-provider adapters, commissions, refunds, creator balances, payout eligibility, tax/compliance records, and dispute workflows.
- **Licensing and rights management:** distinguish ownership claims from licenses granted to buyers; define permitted use, commercial use, modification, redistribution, resale, derivative works, territory, duration, exclusivity, and attribution per listing. Require rights/consent declarations and provide infringement reporting and takedown processes.
- **Trust and safety:** moderation, fraud controls, prohibited-content rules, seller verification where required, transaction audit trails, buyer support, and dispute resolution.

**Ownership and legal rule:** A creator listing an item must have the rights and permissions needed to offer it. VCS must not imply that AI generation automatically grants copyright or unrestricted commercial rights. Terms, provenance, licenses, voice/likeness consent, source-media rights, and jurisdiction-specific obligations require clear handling and legal review. Payment and payout availability depends on supported providers and country eligibility.

**Revenue candidates:** transaction commissions, creator subscriptions/storefront plans, promoted discovery placements, premium listing tools, licensed content bundles, and metered VCS production services. Pricing and commission rates remain subject to market, payment, tax, and margin validation.

## 3. Delivery phases

Dates are planning targets, not promises of completion. Work may move between phases based on test evidence, platform API access, cost, and safety requirements.

### Phase 0 — Platform reliability and execution foundation
**Target:** December 2026 – January 2027  
**Classification:** Infrastructure

- Complete the reviewed durable-task schema and isolated Nonprod validation.
- Establish safe Queue producer/consumer activation path without coupling experiments to Production.
- Validate idempotency, inbox/outbox delivery, leases, fencing, checkpoints, bounded retries, dead-letter handling, and ambiguous-side-effect reconciliation.
- Define media job primitives and durable stage contracts.
- Preserve default-deny permissions, human approval gates, budget enforcement, and auditability.
- Establish provider adapter contracts and capability/quality evaluation requirements.

**Exit criteria:** Critical workflows can survive duplicate delivery and process interruption in isolated tests; no blind duplicate paid generation or publishing; no Production activation without separate review and explicit approval.

### Phase 1 — Product architecture and service contracts
**Target:** January – February 2027  
**Classification:** Infrastructure + product design

- Define Content Factory domain model: workspaces, brands, campaigns, content items, assets, channels, connected accounts, schedules, publication records, analytics snapshots, and approvals.
- Define Dubbing Studio domain model: media projects, source assets, tracks, speakers, character mappings, transcripts, translations, voice profiles, generated takes, synchronization, mixes, reviews, and exports.
- Define stable APIs, event contracts, workflow stages, permission matrix, data retention, and tenant boundaries.
- Build connector capability registry and provider adapter interfaces.
- Complete platform API feasibility review for initial target social networks.
- Create quality benchmarks and representative test sets for dubbing languages and content workflows.

**Exit criteria:** Reviewed contracts and threat/cost models; no provider-specific assumptions embedded in core domain logic.

### Phase 2 — Content Factory MVP
**Target:** February – March 2027  
**Classification:** Product capability

- Campaign and content planning workspace.
- Brand voice and reusable content templates.
- Draft generation for text-first formats and supported media types.
- Content variants and localization.
- Editorial review, version history, and approval gates.
- Calendar and timezone-aware scheduling model.
- Initial supported social connector(s), limited to officially available API capabilities.
- Publishing preflight, idempotency, reconciliation, and audit history.

**Exit criteria:** A user can plan, create, review, approve, and publish supported content to at least one validated integration in a controlled test environment, with reliable task state and traceable outcomes.

### Phase 3 — Social operations and analytics
**Target:** March – April 2027  
**Classification:** Product capability

- Expand social connectors based on API access and customer value.
- Multi-account and multi-brand management.
- Scheduled publishing and failure recovery for supported formats.
- Supported account activity workflows only where official APIs permit.
- Analytics ingestion, reporting, and content comparisons.
- Recommendation loop for future content experiments.
- Agency/client workspaces and role-based collaboration foundations.

**Exit criteria:** Supported connected accounts can be managed with explicit scopes, clear limitations, secure token lifecycle, reliable scheduling, and verifiable analytics provenance.

### Phase 4 — Dubbing Studio Alpha
**Target:** April – May 2027  
**Classification:** Product capability

- Media intake and project management.
- Transcription, timestamps, and speaker diarization.
- Editable transcript and translation workflow.
- Character-to-speaker mapping and approved voice selection.
- Initial multilingual speech generation through replaceable adapters.
- Dialogue timing, subtitles, audio assembly, and export.
- Per-line review, retakes, quality checks, and resumable processing.
- Rights/consent declarations and voice-use controls.

**Exit criteria:** A rights-cleared test video can be processed through a complete reviewable dubbing pipeline for a validated language pair; quality limitations are measurable and visible.

### Phase 5 — Commercial hardening and June 2027 readiness
**Target:** May – June 2027  
**Classification:** Infrastructure + launch readiness

- Security review, tenant isolation tests, permission and OAuth scope review.
- Load, concurrency, long-running media, interruption, recovery, and backup/restore tests.
- Cost controls, transparent usage metering, quotas, subscription entitlements, and billing integration plan.
- Operational dashboards, incident procedures, customer support workflows, and service limitations.
- Legal review for platform terms, content rights, voice consent, privacy, and data retention.
- Closed beta, feedback, quality improvements, and launch acceptance review.

**Commercial-readiness rule:** June 2027 is the target for a controlled commercial launch of validated capabilities, not a claim that every planned integration, language, or advanced media feature will be universally available. Launch scope must be based on passed acceptance tests and actual platform/provider access.

### Phase 6 — Post-launch expansion
**Target:** After June 2027  
**Classification:** Product expansion

- Broader social platform coverage and additional account operations as APIs allow.
- Advanced campaign automation, experimentation, and performance-informed optimization.
- More language pairs, higher-quality expressive dubbing, improved speaker separation, and optional lip-sync.
- Long-form film/series localization, episodic voice consistency, team collaboration, and enterprise workflows.
- Creator/agency marketplace for workflows, templates, voice packs, and specialized agents, subject to rights and licensing.
- Deeper integrations with VCS character creation, video production, and agent marketplace.

## 4. Cross-cutting acceptance requirements

A feature is not commercially ready merely because a demo works. Each critical workflow must have:

- Explicit user-visible states and durable server-side task identity.
- Idempotent submissions and safe handling of duplicate messages.
- Bounded retries, checkpointing, cancellation, and recovery.
- Reconciliation for uncertain external side effects; never blindly repeat publishing or paid generation.
- Per-user, per-workspace, per-project, and global cost controls as appropriate.
- Least-privilege permissions, tenant isolation, encrypted credentials, audit events, and revocation.
- Human approval controls for publishing, external communications, voice cloning, and other sensitive actions.
- Quality checks, provenance, error reporting, and human correction paths.
- Documented provider/platform limitations and graceful degradation.
- Tests and operational evidence appropriate to the risk of the capability.

## 5. Product and revenue model candidates

These are candidates for validation, not finalized pricing:

- Content Factory subscriptions by workspace, connected accounts, seats, and usage tier.
- Usage credits for image, video, audio, and other metered generation.
- Premium social automation and analytics tiers for creators and agencies.
- Dubbing priced by processed media duration, target language, quality tier, and optional services.
- Business/agency plans with client workspaces, collaboration, approvals, and reporting.
- Marketplace revenue from licensed templates, workflows, agent packages, and authorized voice assets.

Pricing must reflect provider costs, storage/egress, processing time, platform limits, support, and gross-margin targets. No paid provider fallback or unbounded processing without explicit budget policy.

## 6. Governance and roadmap change control

- The roadmap records intended scope; it does not itself authorize code changes, production deployment, account connection, provider activation, spending, or external publishing.
- Build infrastructure before dependent product automation.
- Keep VCS business logic and workflow orchestration provider-independent.
- Add new capabilities through reviewed feature branches and pull requests.
- Require explicit owner approval for each PR merge and separate approval for Production or sensitive remote actions.
- Mark a feature complete only after implementation, tests, operational verification, and owner confirmation.
- Revisit priorities using user value, revenue potential, technical risk, cost, API feasibility, and June 2027 launch readiness.


## 7. Ecosystem-wide infrastructure foundations

The product tracks above depend on a broader shared foundation covering marketplace commerce, wallet/payment rails, global onboarding, AI website/app creation, and governed autonomous growth. These foundations must be planned and built before their corresponding product capabilities; they are not implied to be implemented by this roadmap.

The canonical infrastructure work plan is [Ecosystem Infrastructure Foundations](ecosystem-infrastructure-foundations.md). It adds the following shared domains:

- Global identity, tenant/workspace isolation, roles, consent, locale, timezone, and audit.
- Shared durable workflows, agent/tool governance, event contracts, resumability, idempotency, cost reservations, and reconciliation.
- Provider-independent AI/media adapters, asset pipeline, provenance, voice/character identity, and quality evaluation.
- Subscription, entitlement, metering, usage ledger, payment intent, refund, commission, seller balance, and payout foundations.
- Marketplace catalog and creator storefronts for authorized AI assets, images, portraits, audio, video, films, series, scripts, templates, websites, and application packages; rights, licenses, moderation, disputes, and takedowns.
- Fiat payment abstraction and a future non-custodial wallet/payment adapter. Wallet support must never collect private keys or seed phrases and must pass jurisdiction-specific legal, security, and compliance review before activation.
- Social OAuth/token lifecycle, official-API capability registry, scheduling, publishing reconciliation, analytics provenance, and multi-brand workspaces.
- Governed marketing/CRM foundations for leads, consent, suppression, approved outreach, rate limits, attribution, and human escalation.
- Multilingual conversation and onboarding services, capability-aware guide/marketing agent, voice interfaces, and accessible fallback UX.
- Sandboxed website/application build projects, isolated previews, dependency/license/security scanning, deployment approvals, rollback, and cost attribution.

**Phase alignment:** Begin reliability, identity/tenant, workflow, asset, provider, security, and cost foundations in Phase 0. Specify all domain contracts, threat models, permission matrices, and API feasibility in Phase 1. Implement shared product-enabling services in Phases 2–4 alongside their dependent product tracks. Complete commercial, legal, security, and operational acceptance in Phase 5. Expand wallet rails, broader marketplace operations, autonomous marketing, and advanced site/app deployment only after their gates pass.

**Priority rule:** Do not interrupt the current durable Agent Queue and Nonprod safety work to build product surfaces. Add these domains to the infrastructure backlog in dependency order, then deliver them as small reviewed PRs. The detailed plan is authoritative for scope; implementation and activation still require their normal tests and approvals.
