# Budgeted Durable AI Provider Dispatch Contract

## Purpose

This contract composes the durable side-effect journal with AI budget reservations for a trusted durable task handler. It is an opt-in server-side helper. It does not replace the existing non-durable `generateWithAI` path or expand the durable task allowlist.

## Required order

1. Derive the stable logical provider-effect identity from task ID, workflow stage, purpose, and non-secret request identity.
2. Derive a bounded deterministic budget request key from the logical operation key.
3. Persist or verify the exact matching active budget reservations across every applicable budget scope.
4. Persist the lease-fenced `prepared -> dispatching` journal transition.
5. Invoke the trusted provider adapter only after both budget reservation and journal transition are confirmed.
6. On an authoritative not-applied outcome, transition the effect and release every matching active reservation.
7. On an ambiguous outcome, transition to `unknown` and retain reservations. Never automatically redispatch.
8. On provider success, durably record usage and settle every matching reservation before marking the effect `applied`.
9. If usage recording or settlement fails after provider response, mark the effect `unknown` where possible and require reconciliation. Do not repeat the provider call.

## Reservation identity and retry behavior

- A budget request key is deterministic for the task and logical operation; retries do not create a new reservation identity.
- An existing reservation is reusable only when the full set of currently applicable budget rows matches the original budget IDs, status, amount, task, project, and character scope, and remains inside each applicable daily/monthly budget window.
- Any missing, extra, settled, released, expired-window, or mismatched row is a hard conflict. The helper fails closed and does not invoke a provider.
- Concurrent duplicate reservation attempts are accepted only after the committed rows are reread and proven identical.
- Reservations are released only after a confirmed pre-dispatch abort or an authoritative not-applied provider result.
- Unknown outcomes retain reservations for reconciliation.

## Trusted callbacks

The helper requires a trusted server-side `recordUsage` callback. It must durably record the provider response and return `{ saved: true, estimated_cost_usd }`. The helper validates the actual cost and settles all reservations before the journal is marked applied. It returns `budget_record.successAllowed = false` when actual cost exceeds the reserved amount; the calling task handler must stop downstream work and surface budget review rather than treating that result as a successful workflow. The callback must not expose credentials or persist secret request payloads.

The provider's idempotency key is derived from stable task identity. Provider adapters must actually honor it before duplicate-call protection can be claimed.

## Security and activation boundaries

- The helper requires the executor-owned effect context; callers cannot supply lease credentials.
- Budget reservation alone is not owner approval. Existing authorization and approval gates remain independent.
- The durable executor allowlist remains restricted to the existing read-only observer tasks.
- No production AI handler is wired by this change.
- No external provider is activated or called by tests.
- No remote D1 migration, live Queue operation, Worker binding/flag change, secret change, or deployment is performed.
- Synthetic tests validate local ordering and state behavior only; they do not prove remote D1 transaction behavior or provider-side idempotency.

## Failure handling

| Failure window | Required behavior |
|---|---|
| Budget reservation denied | No provider call |
| Journal preparation or dispatch transition denied | No provider call; release any confirmed pre-dispatch reservation |
| Provider says not applied authoritatively | Journal records not-applied; reservations are released |
| Provider outcome is ambiguous | Journal records unknown; reservations remain active |
| Usage recording fails after provider response | No success; effect requires reconciliation; no provider replay |
| Budget settlement fails after provider response | No success; effect requires reconciliation; no provider replay |
| Journal confirmation fails after usage and settlement | No provider replay; retain durable evidence for reconciliation |

This contract intentionally does not promise exactly-once external effects. It establishes a fail-closed composition boundary for a future, separately reviewed AI task-handler integration.
