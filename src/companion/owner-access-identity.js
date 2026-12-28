function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email && email.includes("@") ? email : null;
}

/**
 * Resolve the platform owner only from Cloudflare's authenticated Worker
 * execution context. Never trust identity headers or request-body fields.
 *
 * This function deliberately returns a stable internal owner ID and does not
 * expose or persist the identity provider's email address.
 */
export async function resolveOwnerAccessPrincipal({
  access,
  expectedEmail
} = {}) {
  let getIdentity;
  try {
    getIdentity = access?.getIdentity;
  } catch {
    return {
      ok: false,
      status: 401,
      reason: "identity_unavailable"
    };
  }
  if (typeof getIdentity !== "function") {
    return {
      ok: false,
      status: 401,
      reason: "access_required"
    };
  }

  const configuredEmail = normalizeEmail(expectedEmail);
  if (!configuredEmail) {
    return {
      ok: false,
      status: 503,
      reason: "owner_identity_not_configured"
    };
  }

  let identity;
  try {
    // Avoid dispatching through the callable's mutable `.call` property.
// Reflect.apply preserves the Access receiver without consulting properties
// on the function object itself.
identity = await Reflect.apply(getIdentity, access, []);
  } catch {
    return {
      ok: false,
      status: 401,
      reason: "identity_unavailable"
    };
  }

  let authenticatedEmail;
  try {
    authenticatedEmail = normalizeEmail(identity?.email);
  } catch {
    return {
      ok: false,
      status: 401,
      reason: "identity_missing"
    };
  }
  if (!authenticatedEmail) {
    return {
      ok: false,
      status: 401,
      reason: "identity_missing"
    };
  }

  if (authenticatedEmail !== configuredEmail) {
    return {
      ok: false,
      status: 403,
      reason: "owner_identity_mismatch"
    };
  }

  return {
    ok: true,
    principal: Object.freeze({
      authenticated: true,
      type: "owner",
      id: "owner"
    })
  };
}
