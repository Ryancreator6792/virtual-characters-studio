# Companion Authentication Architecture

**Status:** Owner authentication approach approved for implementation; Cloudflare Access setup remains an owner-operated prerequisite.  
**Scope:** Owner Companion identity only. Customer authentication is deliberately separate and not implemented here.

## 1. Current state

The existing application uses the `ADMIN_API_TOKEN` bearer secret to protect multiple administrative APIs. This is a shared technical credential, not a per-person identity system. The existing Owner Operations Dashboard also asks the operator to enter this token in the browser.

The repository does not currently contain a customer login, account registration, application session store, or trusted customer principal issuer. The Companion contract validator is not an authentication mechanism and must never receive a principal created from request-body fields.

## 2. Owner identity decision

Use Cloudflare Access as the identity-aware entry layer for the Owner Companion.

- Protect only the Owner Companion API path with a Cloudflare Access self-hosted application.
- Use a narrowly scoped Allow policy for the owner's exact identity email address. Do not allow an entire email domain unless that is an explicit later decision.
- The Worker reads the authenticated identity from the platform-provided `ctx.access.getIdentity()` API.
- The application compares the identity email with the Worker environment variable `OWNER_ACCESS_EMAIL`.
- Only an exact case-insensitive match creates the internal principal `{ authenticated: true, type: "owner", id: "owner" }`.
- The email is not returned to the browser, stored in D1, or included in the Companion session context.
- Missing Access context, missing identity, provider errors, missing owner configuration, and identity mismatches fail closed.
- The trusted identity method is invoked with `Reflect.apply` and the Access execution context as its receiver. This avoids dispatch through a mutable `call` property on the function object, which must never be allowed to substitute a caller-controlled identity result.
- The resolver reads the Access method exactly once, invokes that captured method exactly once with the original Access object as its receiver, and converts throwing method or identity-claim accessors into fail-closed denials. Accessor failures must never trigger a second lookup or fall back to caller-controlled identity data.
- The Owner Companion session endpoint is read-only. It does not read D1, invoke AI, write records, or execute tasks.
- The Owner Companion overview endpoint reuses the existing read-only observer, task-queue, and AI-budget data sources. It requires the same verified Access owner identity and never writes to D1, invokes AI, executes tasks, or changes budgets.

Cloudflare Access must be configured for the current Worker hostname and the path:

`virtual-characters-studio.ryan-creator67.workers.dev/api/companion/owner/*`

The public homepage and unrelated public routes must remain outside this path-scoped application. Do not enable Worker-wide or account-wide Access as part of this step.

## 3. Required Cloudflare configuration (manual)

After the code is merged:

1. Open Cloudflare Zero Trust and enable Access if it is not already enabled.
2. Open **Access → Applications** and create a **Self-hosted** application.
3. Set its hostname to the current Worker hostname and its path to `/api/companion/owner/*`.
4. Add an Allow policy that matches only the owner's exact email identity.
5. Save the application and verify an unauthenticated request is redirected to Access login or denied.
6. In the Worker **Production** environment, add the variable `OWNER_ACCESS_EMAIL` with the same exact email address used by the Access policy.
7. Do not add the email address to source code, Git history, tests, or public documentation.

The route intentionally returns `401 Unauthorized` when no Access identity is present and `503` when the expected owner identity is not configured. It returns `403` for an authenticated but non-owner identity.

## 4. Why path-scoped Access

The Worker currently serves both public and administrative routes. Protecting the entire Worker would also affect the public website and unrelated routes. A path-scoped Access application allows the Owner Companion API to require identity while leaving the public homepage available.

The Worker also checks the authenticated identity itself. The application does not trust user-supplied `Authorization`, `X-Forwarded-Email`, `CF-Access-Authenticated-User-Email`, query parameters, or request-body identity fields as proof of authentication.

## 5. Customer authentication

Cloudflare Access is not being selected as the platform's general customer account system in this phase.

Before customer login is implemented, evaluate a dedicated OIDC-compatible identity provider against:

- secure email/password and social login options;
- MFA and account recovery;
- verified identity claims and stable subject identifiers;
- tenant isolation and server-side authorization;
- exportability, data portability, and vendor lock-in;
- pricing at the expected user volume;
- privacy, retention, and regional data handling;
- Cloudflare Workers integration and operational complexity.

Do not create customer sessions from client-provided IDs or reuse the Owner Access identity for customers.

## 6. Legacy administration credentials

This phase does not remove or rotate `ADMIN_API_TOKEN`, change existing administrative route authorization, or alter current dashboard access. Existing token-protected APIs remain unchanged until each route is migrated and tested in a separate, explicit stage.

## 7. Acceptance criteria

- The new Owner Companion session route accepts only a Cloudflare Access identity whose email matches `OWNER_ACCESS_EMAIL`.
- No request header or request-body field can manufacture an Owner principal.
- No identity email is returned in the session response.
- The Owner Companion defaults to Persian and may select any of the ten supported locales.
- The `/api/companion/owner/overview` endpoint returns read-only operational sections only to the verified owner identity.
- The session is read-only and does not access D1, invoke AI, or execute agents.
- Public homepage routes remain unchanged.
- Customer identity and authorization remain separate and unimplemented.
