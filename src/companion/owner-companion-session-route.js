import {
  createCompanionSessionContext
} from "./companion-contracts.js";
import {
  resolveOwnerAccessPrincipal
} from "./owner-access-identity.js";

function jsonResponse(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

/**
 * Establish a read-only Owner Companion session from Cloudflare Access.
 * This route does not read D1, invoke AI, or create a persistent session.
 */
export async function handleOwnerCompanionSessionRoute(
  request,
  env,
  access
) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/companion/owner/session") {
    return null;
  }

  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const resolution = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });

  if (!resolution.ok) {
    const status = resolution.status === 503 ? 503 : resolution.status;
    return jsonResponse({
      error: status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, status);
  }

  const session = createCompanionSessionContext({
    principal: resolution.principal,
    mode: "owner",
    locale: url.searchParams.get("locale")
  });

  return jsonResponse({
    success: true,
    session: {
      schemaVersion: session.schemaVersion,
      mode: session.mode,
      principalId: session.principalId,
      locale: session.locale,
      scope: session.scope,
      capabilities: session.capabilities,
      permissions: session.permissions,
      consent: session.consent
    }
  });
}
