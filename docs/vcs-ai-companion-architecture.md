# VCS AI Companion — Architecture Decision

**Status:** Approved direction; initial Phase B read-only Owner Companion text chat and documentation-grounded knowledge slices merged to main; structured incident handoff slice under review  
**Document type:** Product and technical architecture  
**Canonical language:** English

## 1. Product role

VCS AI Companion is the visible, proactive assistance and orchestration layer for Virtual Characters Studio.

It is not a replacement for the existing eleven specialist agents, and it does not increase their count. It coordinates approved capabilities, explains the platform, guides users, monitors permitted operational signals, and presents actionable recommendations through a consistent character identity.

The Companion has two distinct operating contexts:

- **Owner / Administration mode:** helps the platform owner understand system health, agent activity, queues, costs, incidents, development priorities, and operational decisions.
- **Customer / Guidance mode:** welcomes users, teaches the product, guides workflows, explains features, and recommends relevant platform capabilities.

Context, permissions, data access, and language policy must remain separate between these modes.

## 2. Language policy

The platform supports exactly ten selectable AI conversation/content locales: English (en), Spanish (es), Brazilian Portuguese (pt-BR), German (de), French (fr), Russian (ru), Persian (fa), Arabic (ar), Turkish (tr), and Simplified Chinese (zh-CN). English is the global default except for the Owner Companion.

| AI context | Default locale | Selection rule |
|---|---|---|
| Owner Companion on the management page | Persian (fa) | Owner may select any supported locale; this preference is isolated to the Owner Companion. |
| Customer-facing Companion | English (en) | Uses the customer's own selected locale; falls back to English. |
| Every platform AI agent, including all eleven existing agents | English (en) | Each agent's language preference is independent and may be changed to any supported locale. |
| Every AI character created or provided by the platform | English (en) | Each character's language preference is independent and may be changed to any supported locale. |

The Owner Companion's Persian preference must never cascade into agents, generated characters, customer-facing characters, or other users' sessions. A language setting is resolved only from the relevant context's own preference and its defined default; there is no implicit inheritance between contexts.

Additional rules:

- English is the canonical language for source code, internal identifiers, technical documentation, administration UI, system events, logs, diagnostics, and operational reports.
- Exact error text, file paths, identifiers, and code excerpts remain in English where required for technical precision, even when the Owner Companion explains them in Persian.
- Locale selection must never change authorization, tool access, data scope, or system behavior.
- Missing translations fall back to English; an unsupported locale falls back to the default for that specific context.
- The same ten supported locales are available to Owner Companion, Customer Companion, platform agents, and platform AI characters.

## 3. Proactive behavior

The Companion must not depend exclusively on a user prompt. It should initiate useful, bounded assistance when reliable events or scheduled checks justify it.

Examples:

- On an authorized owner sign-in, present a concise status briefing when fresh data is available.
- Report newly detected failures, stale work, unusual cost signals, security warnings, or blocked workflows.
- Summarize meaningful changes since the previous briefing.
- Suggest the next highest-value action and explain why it matters.
- On a customer's first visit, offer a guided introduction; resume or pause the tour according to the customer's choice.
- Contextually explain a feature when a user reaches an unfamiliar or blocked step.

Proactive messages must be event-driven or scheduled, deduplicated, rate-limited, and suppressible. Do not repeatedly announce unchanged conditions. Do not fabricate status when a source is unavailable; say that the status could not be verified.

## 4. Visible character experience

The Companion has one consistent, platform-owned character identity across the administration and customer experiences.

Planned presentation capabilities:

- Persistent compact assistant presence that can be opened or dismissed.
- Expanded full-screen or large-panel conversation and guided-tour mode.
- Character avatar with expressive states such as idle, listening, speaking, thinking, explaining, and alert.
- Optional future humanoid 2D/3D presentation, with lip synchronization and expressive animation.
- Text conversation and accessible captions/transcripts alongside audio.
- Voice input and voice output, with explicit microphone permission and user-controlled mute/stop controls.

The initial implementation must not require a generated character image, paid avatar service, or external voice subscription. Begin with a replaceable character-rendering interface and a safe static presentation. Select a voice and rendering provider only after cost, licensing, data handling, latency, and quality have been reviewed and explicitly approved.

## 5. Voice and privacy

- Voice is an optional interaction mode, not the only interface.
- Microphone capture begins only after a clear user gesture and browser permission.
- Audio playback follows browser autoplay restrictions; the Companion may proactively show a message, but must not assume it can play sound without permission or prior activation.
- Provide visible listening, processing, and speaking states, plus immediate stop and mute controls.
- Provide text fallback and captions for every spoken response.
- Do not retain raw audio by default. Any future retention or external processing requires a documented purpose, retention policy, disclosure, and approval.
- Never expose one customer's conversation, profile, or content to another customer or to owner dashboards without a legitimate, authorized operational reason.

## 6. Capabilities and permission boundaries

### Read-first capabilities

Subject to the authenticated actor's scope, the Companion may:

- Read platform health and approved operational summaries.
- Read the existing agent registry and task/queue status.
- Read permitted diagnostic summaries and CI/deployment status when an authorized integration is available.
- Explain errors and link them to exact evidence.
- Read customer-visible help content and the current user's own workflow state.
- Prepare reports, plans, drafts, and recommendations.

### Approval-gated actions

The Companion must request explicit confirmation before:

- Spending money, purchasing credits, or enabling paid providers.
- Publishing, sending external communications, or running paid campaigns.
- Changing secrets, permissions, security settings, infrastructure, or production configuration.
- Deleting or irreversibly changing user or platform data.
- Merging code, deploying code, or changing production behavior.
- Accessing sensitive customer data outside the current task's authorized scope.

Approval must be specific to the action, target, and material parameters. A general prior approval is not a blanket authorization for future actions.

### Prohibited behavior

- No bypassing existing agent permissions or authorization checks.
- No pretending a check, action, deployment, or repair succeeded without verified results.
- No unreviewed automatic code changes or production repairs.
- No autonomous paid AI or third-party service activation.
- No unsolicited marketing spam or manipulative upselling.
- No cross-customer data access.

## 7. Relationship with the existing eleven agents

The Companion is the user-facing coordinator and guide, not a substitute for specialist agents.

It should delegate bounded tasks to existing agents through their established task and permission systems. It must preserve each agent's autonomy level, allowed tools, permissions, and approval requirements. Each agent's language preference is a separate setting and defaults to English.

The existing System Observer and Technology Operator remain read-only specialist sources for operational monitoring and technical recommendations. The Companion may summarize their verified findings and prepare a handoff for the human technical lead.

## 8. Technical handoff and incident workflow

For a technical incident, the Companion should produce a structured report containing:

1. Incident title and severity.
2. Exact affected route, task, component, or workflow.
3. First observed and most recent timestamps, when available.
4. Exact error text or a sanitized excerpt.
5. Evidence source and verification status.
6. User impact and operational risk.
7. What has already been checked.
8. Suggested next diagnostic step.
9. Actions explicitly not taken.

The report is then handed to the platform owner and technical lead for investigation. The Companion must not claim to have repaired an issue unless a permitted action was executed and independently verified.

## 9. Proposed logical architecture

Keep these concerns modular and provider-independent:

- **Companion Core:** conversation context, intent classification, response policy, and orchestration.
- **Identity & Session Context:** authenticated actor, owner/customer mode, locale, consent, and scoped context.
- **Knowledge & Guidance:** versioned product documentation, onboarding paths, and contextual help.
- **Proactive Event Engine:** event subscriptions, scheduled checks, deduplication, notification preferences, and escalation.
- **Tool Gateway:** narrow typed tools that call existing application services and enforce authorization.
- **Voice Gateway:** speech input/output adapters, consent state, captions, and provider-neutral interfaces.
- **Character Presentation:** replaceable avatar/animation renderer, expression state, and speaking-state synchronization.
- **Audit & Observability:** traceable recommendations, approvals, tool calls, outcomes, and failure reports.

The Companion must call existing domain services through explicit interfaces rather than directly mutating database tables or bypassing route-level authorization.

## 10. Delivery phases

### Phase A — Foundations
- Finalize owner/customer context separation.
- Define trusted identity, session, locale, consent, and permission contracts.
- Define independent language defaults for Owner Companion, Customer Companion, platform agents, and platform AI characters.
- Define structured status and incident-report schemas.
- Inventory existing health, observer, agent, task, budget, and deployment sources.
- Keep all behavior read-only.

### Phase B — Text Companion
- Add authenticated administration-side Companion panel.
- Initial implementation slice: protected Owner-only Persian text panel with read-only, source-grounded answers for platform health, Agent registry, task queue, and AI budget summaries.
- The initial chat uses deterministic intent routing and existing server-side data services; it does not invoke a generative AI model, persist conversations, execute tasks, write data, or activate paid services. A provider-independent model adapter remains a separate, explicitly gated follow-up.
- Add customer-side onboarding and contextual help.
- Add grounded answers from approved platform documentation.
- Add structured technical handoff reports.
- Add audit records and proactive notification preferences.

### Phase C — Proactive monitoring
- Add deduplicated event-driven and scheduled briefings.
- Add severity thresholds, quiet hours, and notification controls.
- Verify every reported condition against an authoritative source.

### Phase D — Voice
- Add push-to-talk speech input and speech output behind explicit consent.
- Add captions, mute/stop, language selection, and provider cost controls.
- Evaluate provider options before enabling external processing.

### Phase E — Character presentation
- Introduce the approved character identity and renderer.
- Add expressive states, lip synchronization, and guided visual demonstrations.
- Keep a low-bandwidth/static fallback and accessibility support.

### Phase F — Controlled actions
- Add narrowly scoped actions one at a time.
- Require explicit per-action approval for sensitive operations.
- Test authorization, replay protection, auditability, failure recovery, and cost limits before enabling each action.

## 11. Non-functional requirements

- Secure by default; server-side authorization on every tool call.
- Strict separation of owner and customer data.
- English canonical operational records and identifiers.
- Ten-locale AI language selection with independent per-context preferences and safe English fallback except for the Owner Companion default.
- Provider-independent voice and character interfaces.
- No paid generation or third-party provider activation without explicit approval.
- Accessible keyboard, screen-reader, caption, and text alternatives.
- Mobile-first responsive behavior.
- Bounded latency, retries, event volume, and operating cost.
- Complete auditability for approvals and actions.
- Graceful degradation when AI, voice, animation, or monitoring sources are unavailable.

## 12. Initial acceptance criteria

The first implementation milestone is complete only when:

- The owner can open a protected Companion panel without exposing it publicly.
- Owner-facing conversation defaults to Persian while administration UI and technical records remain English.
- Customer guidance follows the customer's selected supported locale, with English fallback.
- Every platform AI agent and AI character defaults to English and can independently select any of the ten supported locales.
- Changing the Owner Companion locale does not alter any agent, character, or customer locale.
- The Companion can produce a verified, read-only operational briefing from existing sources.
- It can create a structured incident handoff without changing production state.
- It can initiate a deduplicated proactive notification from a verified event.
- No microphone or audio processing begins without user permission/gesture.
- All sensitive actions are denied unless a specific approval flow authorizes them.
- Existing eleven agents and their permission rules remain unchanged.

**Current implementation status:** Language defaults and session-language contracts are being formalized as pure, testable policy. No Companion runtime, voice provider, avatar service, paid integration, or new production permission is enabled by this decision.


## 13. Implementation status — 2026-12-18

The first Phase B Owner Companion text-chat slice was merged to `main` on 2026-12-17. The documentation-grounded knowledge slice was merged to `main` on 2026-12-17. Structured incident handoffs are under review on `feature/owner-companion-incident-handoffs`.

Implemented in this slice:
- Owner-authenticated chat page served only under the existing protected `/api/companion/owner/*` route namespace.
- Owner identity is resolved exclusively from Cloudflare Access execution context.
- Read-only question routing for platform health, Agent registry, task queue, and AI budget reports, using the existing server-side domain services.
- Each response includes generation time, source availability, and an explicit safety declaration.
- Persian is the default locale; the existing ten-locale session contract remains unchanged.
- Request size and message length are bounded; the interface does not persist chat history.

Not implemented by this slice:
- Generative model calls or a model-provider adapter.
- Retrieval over the full VCS documentation corpus; the current follow-up is a bounded curated index of approved canonical sections only.
- Customer-facing Companion.
- Proactive notifications, voice, avatar animation, or action execution.

The chat and documentation knowledge slices are merged to `main`; production Worker deployment is a separate step and is not authorized by those merges.


## 14. Documentation-grounded knowledge slice — 2026-12-18

The follow-up Phase B slice adds a small, version-controlled knowledge index derived from approved canonical documentation:
- `docs/vcs-ai-companion-architecture.md`
- `docs/owner-companion-permission-model.md`

Behavior and boundaries:
- Owner questions outside the live operational report intents are matched against curated entries using bounded Unicode token matching.
- Answers include the canonical source file and section for each matched entry.
- Persian and English answer text are provided from the same approved knowledge entries.
- No match returns an explicit “not verified in connected documentation” response rather than a guess.
- Documentation questions do not require operational D1 access and do not trigger Observer, queue, or budget reads.
- This is not yet full-corpus retrieval, semantic embeddings, generative AI, or a model-provider adapter.
- The knowledge index is code-owned and must be updated alongside changes to its canonical source documents.

The slice remains read-only: no model calls, database writes, task execution, paid services, permission changes, or conversation persistence.


## 15. Structured incident handoff slice — 2026-12-18

The next Phase B slice converts actual System Observer findings into bounded structured technical handoffs.

Behavior and boundaries:
- Only findings returned by the live System Observer are eligible; missing or invalid Observer evidence produces no report.
- Reports include severity, source component, observed timestamp, sanitized finding excerpt, verification state, checks completed, next diagnostic step, and actions explicitly not taken.
- Credential-like text is redacted through the existing incident-report contract.
- The Owner Companion attaches the structured handoffs to health responses and keeps the original Observer evidence references visible.
- The report builder is pure and read-only; it does not access D1, mutate tasks, change permissions, or execute remediation.
- Every handoff explicitly states that no remediation was performed and requires human review.

The slice does not add automated incident repair, notifications, production changes, or paid services. It must pass its contract tests and owner review before merge.
