# Stable Provider Effect Identity Contract

## Purpose

Build deterministic journal identity before calling the journal-guarded provider dispatch boundary. The helper derives one operation key from the durable task, workflow stage, and operation purpose, and computes a SHA-256 fingerprint from a canonical JSON representation of the non-secret provider request identity.

## Identity rules

- The operation key is deterministic for the tuple `(taskId, stage, purpose)`; retries and lease generations must reuse it.
- A distinct logical effect must use a distinct purpose or stage. Do not add attempt numbers, lease generations, timestamps, or random values to the key.
- Request object keys are sorted recursively. Array order is preserved. Strings, booleans, null, and finite numbers are supported; negative zero is normalized to zero.
- Undefined values, non-finite numbers, bigint, functions, symbols, cycles, sparse arrays, accessors, non-plain objects, symbol keys, and prototype-sensitive keys are rejected.
- The fingerprint is SHA-256 over UTF-8 canonical JSON and is suitable for the existing journal's lowercase 64-character digest contract.

## Caller responsibilities

- Pass only the non-secret identity of the exact request that will be sent to the provider. Do not include credentials, authorization headers, raw payment data, or secrets.
- Include every request field that can materially change the external effect, including model/provider options and resource identifiers.
- Keep the canonical request identity aligned with the actual adapter payload. The helper does not send requests, reserve budget, authorize actions, or prove provider idempotency.
- Feed the returned `operationKey` and `requestFingerprint` into `dispatchJournaledAgentTaskEffect`. Never bypass that dispatch boundary for effects governed by the durable journal.

## Verification boundary

Synthetic Node tests prove deterministic canonicalization, retry-stable operation identity, task/stage/purpose isolation, and fail-closed input validation. They do not prove remote D1 behavior, external provider idempotency, exactly-once effects, or deployment readiness.
