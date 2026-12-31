import { isVcsRuntimeRole } from "./agent-organizational-role-contracts.js";

const MAX_TOKEN_LENGTH = 16_384;
const MAX_IDENTIFIER_LENGTH = 128;
const DEFAULT_MAX_LIFETIME_SECONDS = 300;
const DEFAULT_CLOCK_SKEW_SECONDS = 30;
const VERIFIED_PRINCIPALS = new WeakSet();

export function isVcsVerifiedAgentPrincipal(principal) {
  return Boolean(principal && typeof principal === "object" &&
    VERIFIED_PRINCIPALS.has(principal));
}

function deny(reason) {
  return Object.freeze({ ok: false, reason });
}

function requiredConfigText(value, field, maxLength = 512) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error(field + " is required and must be a bounded string.");
  }
  return value.trim();
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("JWT segment encoding is invalid.");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function decodeJsonSegment(value) {
  const bytes = decodeBase64Url(value);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JWT JSON segment must be an object.");
  }
  return parsed;
}

function normalizeLifetime(value) {
  if (value === undefined) return DEFAULT_MAX_LIFETIME_SECONDS;
  if (!Number.isSafeInteger(value) || value < 1 || value > 900) {
    throw new Error("maxLifetimeSeconds must be between 1 and 900.");
  }
  return value;
}

function normalizeClockSkew(value) {
  if (value === undefined) return DEFAULT_CLOCK_SKEW_SECONDS;
  if (!Number.isSafeInteger(value) || value < 0 || value > 120) {
    throw new Error("clockSkewSeconds must be between 0 and 120.");
  }
  return value;
}

function validIdentifier(value) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= MAX_IDENTIFIER_LENGTH && value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function audienceMatches(claim, expectedAudience) {
  return claim === expectedAudience ||
    (Array.isArray(claim) && claim.length > 0 &&
      claim.every(item => typeof item === "string") &&
      claim.includes(expectedAudience));
}

/**
 * Verifies a short-lived RS256 agent identity assertion.
 *
 * publicKeyPem, issuer, and audience must come from trusted server-side
 * configuration. Never pass request headers, query parameters, or body fields
 * as verifier configuration. A verified identity is not a mission grant,
 * delegation decision, tool permission, task assignment, or execution permit.
 */
export async function verifyVcsAgentPrincipalAssertion({
  token,
  publicKeyPem,
  issuer,
  audience,
  now = Date.now(),
  maxLifetimeSeconds,
  clockSkewSeconds,
  cryptoProvider = globalThis.crypto
} = {}) {
  let trustedIssuer;
  let trustedAudience;
  let trustedPublicKey;
  let lifetime;
  let skew;
  try {
    trustedIssuer = requiredConfigText(issuer, "issuer");
    trustedAudience = requiredConfigText(audience, "audience");
    trustedPublicKey = requiredConfigText(publicKeyPem, "publicKeyPem", 8192);
    lifetime = normalizeLifetime(maxLifetimeSeconds);
    skew = normalizeClockSkew(clockSkewSeconds);
  } catch {
    return deny("trusted_verifier_configuration_invalid");
  }

  if (typeof token !== "string" || token.length < 1 || token.length > MAX_TOKEN_LENGTH) {
    return deny("assertion_missing_or_invalid");
  }
  if (!Number.isFinite(now) || now < 0) return deny("verification_time_invalid");
  if (!cryptoProvider?.subtle ||
      typeof cryptoProvider.subtle.importKey !== "function" ||
      typeof cryptoProvider.subtle.verify !== "function") {
    return deny("cryptographic_verification_unavailable");
  }

  const segments = token.split(".");
  if (segments.length !== 3) return deny("assertion_format_invalid");

  let header;
  let claims;
  let signature;
  try {
    header = decodeJsonSegment(segments[0]);
    claims = decodeJsonSegment(segments[1]);
    signature = decodeBase64Url(segments[2]);
  } catch {
    return deny("assertion_encoding_invalid");
  }

  if (header.alg !== "RS256" || header.typ !== "JWT" ||
      Object.hasOwn(header, "crit") || Object.hasOwn(header, "b64") ||
      Object.keys(header).some(key => !["alg", "typ"].includes(key))) {
    return deny("assertion_header_not_allowed");
  }

  let publicKey;
  let signatureValid = false;
  try {
    const pemBody = trustedPublicKey
      .replace(/-----BEGIN PUBLIC KEY-----/g, "")
      .replace(/-----END PUBLIC KEY-----/g, "")
      .replace(/\s+/g, "");
    const spki = Uint8Array.from(atob(pemBody), character => character.charCodeAt(0));
    publicKey = await cryptoProvider.subtle.importKey(
      "spki",
      spki,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    signatureValid = await cryptoProvider.subtle.verify(
      { name: "RSASSA-PKCS1-v1_5" },
      publicKey,
      signature,
      new TextEncoder().encode(segments[0] + "." + segments[1])
    );
  } catch {
    return deny("assertion_signature_verification_failed");
  }
  if (!signatureValid) return deny("assertion_signature_invalid");

  if (claims.iss !== trustedIssuer) return deny("assertion_issuer_mismatch");
  if (!audienceMatches(claims.aud, trustedAudience)) return deny("assertion_audience_mismatch");
  if (!validIdentifier(claims.sub) || !validIdentifier(claims.jti)) {
    return deny("assertion_principal_identity_invalid");
  }
  if (!validIdentifier(claims.role) || !isVcsRuntimeRole(claims.role)) {
    return deny("assertion_runtime_role_invalid");
  }

  const nowSeconds = Math.floor(now / 1000);
  if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
      claims.exp <= claims.iat || claims.exp - claims.iat > lifetime) {
    return deny("assertion_lifetime_invalid");
  }
  if (claims.iat > nowSeconds + skew) return deny("assertion_issued_in_future");
  if (claims.exp <= nowSeconds - skew) return deny("assertion_expired");
  if (claims.nbf !== undefined &&
      (!Number.isSafeInteger(claims.nbf) || claims.nbf > nowSeconds + skew)) {
    return deny("assertion_not_yet_valid");
  }

  const principal = Object.freeze({
    authenticated: true,
    type: "agent",
    id: claims.sub,
    roleId: claims.role,
    issuer: trustedIssuer,
    assertionId: claims.jti,
    issuedAt: new Date(claims.iat * 1000).toISOString(),
    expiresAt: new Date(claims.exp * 1000).toISOString()
  });
  VERIFIED_PRINCIPALS.add(principal);

  return Object.freeze({
    ok: true,
    principal,
    evidence: Object.freeze({
      verified: true,
      method: "RS256",
      audience: trustedAudience
    }),
    authorization: Object.freeze({
      missionGranted: false,
      delegationGranted: false,
      toolAccessGranted: false,
      taskAssignmentGranted: false,
      executionGranted: false
    })
  });
}
