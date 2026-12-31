import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import { evaluateVcsAgentMissionScopeAdmission } from "../src/agents/agent-mission-scope-admission.js";

const cryptoProvider = webcrypto;
const encoder = new TextEncoder();
const now = Date.UTC(2026, 11, 31, 12, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}

function jsonSegment(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function signedPrincipal() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const pem = "-----BEGIN PUBLIC KEY-----\\n" +
    btoa(binary).match(/.{1,64}/g).join("\\n") +
    "\\n-----END PUBLIC KEY-----";
  const issuedAt = Math.floor(now / 1000);
  const header = jsonSegment({ alg: "RS256", typ: "JWT" });
  const claims = jsonSegment({
    iss: issuer, aud: audience, sub: "vcs-agent-senior-engineering-01",
    role: "senior_engineering_agent", jti: "scope-admission-test-01",
    iat: issuedAt, nbf: issuedAt, exp: issuedAt + 120
  });
  const signingInput = header + "." + claims;
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, encoder.encode(signingInput)
  );
  const result = await verifyVcsAgentPrincipalAssertion({
    token: signingInput + "." + base64Url(new Uint8Array(signature)),
    publicKeyPem: pem, issuer, audience, now, cryptoProvider
  });
  assert.equal(result.ok, true);
  return result.principal;
}

function readbacks() {
  return {
    registryReadback: {
      records: [{
        agentId: "vcs-agent-senior-engineering-01",
        roleId: "senior_engineering_agent",
        status: "active",
        createdAt: "2026-12-30T00:00:00Z",
        roleBindingVersion: 1,
        credentialKeyIds: ["key-senior-01"],
        scopes: ["mission:inspect", "mission:delegate"]
      }],
      integrity: { verified: true, readOnly: true }
    },
    missionReadback: {
      mission: {
        missionId: "mission-2026-12-31-001",
        status: "active",
        expiresAt: now + 60_000,
        authorizedAgentIds: ["vcs-agent-senior-engineering-01"],
        allowedScopes: ["mission:inspect", "mission:delegate"]
      },
      integrity: { verified: true, readOnly: true }
    }
  };
}

test("admits a verified active agent only for a scope in both registry and mission", async () => {
  const principal = await signedPrincipal();
  const input = { ...readbacks(), verifiedPrincipal: principal,
    requiredScope: "mission:delegate", now };
  const result = evaluateVcsAgentMissionScopeAdmission(input);
  assert.equal(result.admitted, true);
  assert.equal(result.agentId, "vcs-agent-senior-engineering-01");
  assert.equal(result.requiredScope, "mission:delegate");
  assert.equal(result.safety.taskAssigned, false);
  assert.equal(result.safety.executionAuthorized, false);
});

test("rejects a forged principal and unverified readbacks", async () => {
  const principal = await signedPrincipal();
  const reads = readbacks();
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, verifiedPrincipal: { ...principal }, requiredScope: "mission:inspect", now
  }).reason, "verified_agent_principal_required");
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, registryReadback: { ...reads.registryReadback,
      integrity: { verified: false, readOnly: true } },
    verifiedPrincipal: principal, requiredScope: "mission:inspect", now
  }).reason, "verified_read_only_identity_registry_required");
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, missionReadback: { ...reads.missionReadback,
      integrity: { verified: false, readOnly: true } },
    verifiedPrincipal: principal, requiredScope: "mission:inspect", now
  }).reason, "verified_read_only_mission_envelope_required");
});

test("rejects disabled identities, role mismatch, and missing mission scope", async () => {
  const principal = await signedPrincipal();
  const reads = readbacks();
  const disabled = { ...reads.registryReadback, records: reads.registryReadback.records.map(
    record => ({ ...record, status: "disabled" })
  ) };
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, registryReadback: disabled, verifiedPrincipal: principal,
    requiredScope: "mission:inspect", now
  }).reason, "agent_identity_not_active");

  const wrongRole = { ...reads.registryReadback, records: reads.registryReadback.records.map(
    record => ({ ...record, roleId: "debugging_agent" })
  ) };
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, registryReadback: wrongRole, verifiedPrincipal: principal,
    requiredScope: "mission:inspect", now
  }).reason, "agent_identity_role_mismatch");

  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, verifiedPrincipal: principal, requiredScope: "mission:execute", now
  }).reason, "mission_scope_not_granted");
});

test("rejects expired or unrelated mission envelopes", async () => {
  const principal = await signedPrincipal();
  const reads = readbacks();
  const expired = { ...reads.missionReadback, mission: {
    ...reads.missionReadback.mission, expiresAt: now
  } };
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, missionReadback: expired, verifiedPrincipal: principal,
    requiredScope: "mission:inspect", now
  }).reason, "mission_envelope_invalid_or_expired");

  const unrelated = { ...reads.missionReadback, mission: {
    ...reads.missionReadback.mission, authorizedAgentIds: ["vcs-agent-other"]
  } };
  assert.equal(evaluateVcsAgentMissionScopeAdmission({
    ...reads, missionReadback: unrelated, verifiedPrincipal: principal,
    requiredScope: "mission:inspect", now
  }).reason, "agent_not_authorized_for_mission");
});
