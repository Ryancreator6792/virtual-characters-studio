import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import {
  isVcsVerifiedAgentPrincipal,
  verifyVcsAgentPrincipalAssertion
} from "../src/agents/agent-principal-assertion.js";

const encoder = new TextEncoder();
const now = Date.UTC(2026, 11, 31, 12, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const cryptoProvider = webcrypto;

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function createKeyPair() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const pem = "-----BEGIN PUBLIC KEY-----\n" +
    btoa(binary).match(/.{1,64}/g).join("\n") +
    "\n-----END PUBLIC KEY-----";
  return { privateKey: pair.privateKey, publicKeyPem: pem };
}

async function signClaims(privateKey, claims, header = { alg: "RS256", typ: "JWT" }) {
  const first = encodeJson(header);
  const second = encodeJson(claims);
  const input = first + "." + second;
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    privateKey,
    encoder.encode(input)
  );
  return input + "." + base64Url(new Uint8Array(signature));
}

function defaultClaims(overrides = {}) {
  const issuedAt = Math.floor(now / 1000);
  return {
    iss: issuer,
    aud: audience,
    sub: "agent:senior-engineering-01",
    role: "senior_engineering_agent",
    jti: "assertion-unique-001",
    iat: issuedAt,
    nbf: issuedAt,
    exp: issuedAt + 120,
    ...overrides
  };
}

test("verifies a signed agent principal and returns no implicit execution authority", async () => {
  const keys = await createKeyPair();
  const token = await signClaims(keys.privateKey, defaultClaims());
  const result = await verifyVcsAgentPrincipalAssertion({
    token,
    publicKeyPem: keys.publicKeyPem,
    issuer,
    audience,
    now,
    cryptoProvider
  });

  assert.equal(result.ok, true);
  assert.equal(result.principal.id, "agent:senior-engineering-01");
  assert.equal(result.principal.roleId, "senior_engineering_agent");
  assert.equal(isVcsVerifiedAgentPrincipal(result.principal), true);
  assert.equal(isVcsVerifiedAgentPrincipal({ ...result.principal }), false);
  assert.equal(result.evidence.verified, true);
  assert.equal(result.authorization.missionGranted, false);
  assert.equal(result.authorization.executionGranted, false);
});

test("rejects a modified payload and a signature from another key", async () => {
  const keys = await createKeyPair();
  const other = await createKeyPair();
  const token = await signClaims(keys.privateKey, defaultClaims());
  const [header, payload, signature] = token.split(".");
  const tampered = header + "." + encodeJson(defaultClaims({ role: "central_intelligence" })) + "." + signature;

  const invalidPayload = await verifyVcsAgentPrincipalAssertion({
    token: tampered, publicKeyPem: keys.publicKeyPem, issuer, audience, now, cryptoProvider
  });
  const wrongKey = await verifyVcsAgentPrincipalAssertion({
    token, publicKeyPem: other.publicKeyPem, issuer, audience, now, cryptoProvider
  });

  assert.equal(invalidPayload.reason, "assertion_signature_invalid");
  assert.equal(wrongKey.reason, "assertion_signature_invalid");
});

test("rejects issuer, audience, role, expiry, and future-issued assertions", async () => {
  const keys = await createKeyPair();
  const verify = async (overrides, currentTime = now) => {
    const token = await signClaims(keys.privateKey, defaultClaims(overrides));
    return verifyVcsAgentPrincipalAssertion({
      token, publicKeyPem: keys.publicKeyPem, issuer, audience, now: currentTime, cryptoProvider
    });
  };

  assert.equal((await verify({ iss: "https://attacker.invalid" })).reason, "assertion_issuer_mismatch");
  assert.equal((await verify({ aud: "other-runtime" })).reason, "assertion_audience_mismatch");
  assert.equal((await verify({ role: "founder_owner" })).reason, "assertion_runtime_role_invalid");
  assert.equal((await verify({ iat: Math.floor(now / 1000) - 200, exp: Math.floor(now / 1000) - 60 })).reason, "assertion_expired");
  assert.equal((await verify({ iat: Math.floor(now / 1000) + 300, exp: Math.floor(now / 1000) + 400 })).reason, "assertion_issued_in_future");
});

test("rejects malformed headers, missing identity claims, and invalid verifier configuration", async () => {
  const keys = await createKeyPair();
  const badHeader = await signClaims(keys.privateKey, defaultClaims(), { alg: "none", typ: "JWT" });
  const missingIdentity = await signClaims(keys.privateKey, defaultClaims({ sub: "" }));
  const valid = await signClaims(keys.privateKey, defaultClaims());

  assert.equal((await verifyVcsAgentPrincipalAssertion({
    token: badHeader, publicKeyPem: keys.publicKeyPem, issuer, audience, now, cryptoProvider
  })).reason, "assertion_header_not_allowed");
  assert.equal((await verifyVcsAgentPrincipalAssertion({
    token: missingIdentity, publicKeyPem: keys.publicKeyPem, issuer, audience, now, cryptoProvider
  })).reason, "assertion_principal_identity_invalid");
  assert.equal((await verifyVcsAgentPrincipalAssertion({
    token: valid, publicKeyPem: "", issuer, audience, now, cryptoProvider
  })).reason, "trusted_verifier_configuration_invalid");
  assert.equal((await verifyVcsAgentPrincipalAssertion({
    token: "not-a-jwt", publicKeyPem: keys.publicKeyPem, issuer, audience, now, cryptoProvider
  })).reason, "assertion_format_invalid");
});

test("rejects unsupported algorithms and excessive token lifetime", async () => {
  const keys = await createKeyPair();
  const tooLong = await signClaims(keys.privateKey, defaultClaims({
    exp: Math.floor(now / 1000) + 301
  }));
  const token = await signClaims(keys.privateKey, defaultClaims(), { alg: "HS256", typ: "JWT" });

  assert.equal((await verifyVcsAgentPrincipalAssertion({
    token, publicKeyPem: keys.publicKeyPem, issuer, audience, now, cryptoProvider
  })).reason, "assertion_header_not_allowed");
  assert.equal((await verifyVcsAgentPrincipalAssertion({
    token: tooLong, publicKeyPem: keys.publicKeyPem, issuer, audience, now, cryptoProvider
  })).reason, "assertion_lifetime_invalid");
});
