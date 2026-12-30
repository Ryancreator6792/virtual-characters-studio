# Agent Delegation Identity Trust Boundary

## Purpose

Define the security boundary required before VCS treats an organizational role as an authenticated delegator identity. Existing role contracts describe permitted organizational relationships; they do not authenticate the caller.

## Current limitation

The current assignment API accepts `assignedBy` and `delegatorRoleId` as request fields. These values are caller-provided metadata. A role-delegation decision based only on those values is not proof that the caller is entitled to act in that role.

Accordingly, the current role-bound assignment implementation is a policy consistency check, not an authentication or authorization boundary. It must not be presented as protection against a malicious or compromised caller able to choose those fields.

## Required future trust model

1. **Authenticated principal:** derive the requester identity from a trusted runtime authentication mechanism, never from a free-form request field.
2. **Server-side role binding:** resolve the principal's active organizational role from a trusted, integrity-protected source. Reject missing, disabled, expired, ambiguous, or mismatched bindings.
3. **Delegation policy:** evaluate the authenticated role against the target agent's registered organizational role and the versioned delegation contract.
4. **Durable provenance:** persist the authenticated principal identifier, resolved role, target role, policy version, and a stable authentication evidence reference with the assignment and its append-only audit event.
5. **Replay and concurrency:** bind idempotency to the authenticated principal and the full delegation decision; preserve atomic assignment and audit-event creation.
6. **Fail closed:** missing or unverifiable identity evidence must deny assignment. Caller-supplied role labels must never upgrade authority.
7. **Owner-reserved actions:** production changes, secrets, destructive data operations, external publishing or communications, payments, material spend, and ownership/access-control changes remain owner-gated.
8. **No implicit execution:** authenticated assignment does not itself authorize task claiming, tool invocation, dispatch, provider calls, or execution.

## Evidence requirements

Before enabling runtime delegation, tests must demonstrate:

- forged caller-supplied role fields cannot impersonate a privileged delegator;
- identity evidence is verified at the trusted persistence boundary;
- principal-to-role bindings are active, unique, and revocable;
- audit records preserve the exact authenticated principal and policy version;
- idempotent replay cannot substitute another principal or role;
- invalid, stale, missing, or tampered evidence is rejected;
- assignment and audit evidence remain atomic and append-only.

## Implementation sequence

1. Identify and document the VCS runtime authentication/principal source.
2. Define a narrow verified-principal readback contract backed by that source.
3. Update assignment persistence to derive actor and role from verified evidence.
4. Bind execution admission to the persisted identity evidence and audit event.
5. Add adversarial tests and independent review.
6. Keep the feature non-production and non-dispatching until the owner separately approves any activation.

## Safety statement

This document defines requirements only. It does not create credentials, authenticate agents, grant permissions, activate queues, run migrations, deploy workers, or authorize execution.
