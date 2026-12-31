import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import { evaluateVcsAgentDelegationAdmission } from "../src/agents/agent-delegation-admission.js";

const encoder = new TextEncoder();
const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 15, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const delegatorId = "vcs-agent-senior-engineering-01";
const targetId = "vcs-agent-specialist-fixer-01";

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function jsonSegment(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function principal() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const pem = "-----BEGIN PUBLIC KEY-----\n" +
    btoa(binary).match(/.{1,64}/g).join("\n") +
    "\n-----END PUBLIC KEY-----";
  const issuedAt = Math.floor(now / 1000);
  const signingInput = jsonSegment({ alg: "RS256", typ: "JWT" }) + "." +
    jsonSegment({
      iss: issuer, aud: audience, sub: delegatorId,
      role: "senior_engineering_agent", jti: "delegation-admission-test-01",
      iat: issuedAt, nbf: issuedAt, exp: issuedAt + 180
    });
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

function readbacks(overrides = {}) {
  const registryRecords = [
    {
      agentId: delegatorId, roleId: "senior_engineering_agent", status: "active",
      createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["key-senior-01"],
      scopes: ["mission:delegate", "mission:inspect"]
    },
    {
      agentId: targetId, roleId: "specialist_fixer_agent", status: "active",
      createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["key-fixer-01"],
      scopes: ["mission:accept_delegation", "mission:inspect"]
    }
  ];
  return {
    registryReadback: {
      records: overrides.records ?? registryRecords,
      integrity: { verified: true, readOnly: true }
    },
    missionReadback: {
      mission: {
        missionId: "mission-root-2026-12-31-01",
        status: "active",
        expiresAt: now + 60_000,
        authorizedAgentIds: overrides.authorizedAgentIds ?? [delegatorId, targetId],
        allowedScopes: overrides.allowedScopes ?? [
          "mission:delegate", "mission:accept_delegation"
        ]
      },
      integrity: { verified: true, readOnly: true }
    }
  };
}

test("admits a signed senior engineering delegator to an authorized active fixer", async () => {
  const verifiedDelegatorPrincipal = await principal();
  const result = evaluateVcsAgentDelegationAdmission({
    ...readbacks(), verifiedDelegatorPrincipal, targetAgentId: targetId, now
  });
  assert.equal(result.admitted, true);
  assert.equal(result.missionId, "mission-root-2026-12-31-01");
  assert.equal(result.delegatorAgentId, delegatorId);
  assert.equal(result.targetAgentId, targetId);
  assert.equal(result.targetRoleId, "specialist_fixer_agent");
  assert.equal(result.safety.handoffCreated, false);
  assert.equal(result.safety.executionAuthorized, false);
});

test("rejects forged principals and unverified registry or mission snapshots", async () => {
  const verifiedDelegatorPrincipal = await principal();
  const reads = readbacks();
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...reads, verifiedDelegatorPrincipal: { ...verifiedDelegatorPrincipal },
    targetAgentId: targetId, now
  }).reason, "verified_delegator_principal_required");
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...reads, registryReadback: { ...reads.registryReadback,
      integrity: { verified: false, readOnly: true } },
    verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "verified_read_only_identity_registry_required");
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...reads, missionReadback: { ...reads.missionReadback,
      integrity: { verified: false, readOnly: true } },
    verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "verified_read_only_mission_envelope_required");
});

test("rejects inactive, unknown, unauthorized, or self-delegation targets", async () => {
  const verifiedDelegatorPrincipal = await principal();
  const reads = readbacks();
  const inactive = reads.registryReadback.records.map(record =>
    record.agentId === targetId ? { ...record, status: "disabled" } : record
  );
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...readbacks({ records: inactive }), verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "delegation_target_identity_not_active");
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...reads, verifiedDelegatorPrincipal,
    targetAgentId: "vcs-agent-unknown-01", now
  }).reason, "target_not_authorized_for_mission");
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...reads, verifiedDelegatorPrincipal,
    targetAgentId: delegatorId, now
  }).reason, "self_delegation_prohibited");
});

test("rejects missing target scope and unauthorized organizational role paths", async () => {
  const verifiedDelegatorPrincipal = await principal();
  const reads = readbacks();
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...readbacks({ allowedScopes: ["mission:delegate"] }),
    verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "delegation_target_scope_not_granted");

  const qaRecords = reads.registryReadback.records.map(record =>
    record.agentId === targetId ? { ...record, roleId: "qa_test_agent" } : record
  );
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...readbacks({ records: qaRecords }), verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "organizational_role_delegation_denied:delegation_not_in_role_contract");
});

test("rejects expired mission envelopes and missing delegator scope", async () => {
  const verifiedDelegatorPrincipal = await principal();
  const reads = readbacks();
  const expired = {
    ...reads.missionReadback,
    mission: { ...reads.missionReadback.mission, expiresAt: now }
  };
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...reads, missionReadback: expired, verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "mission_envelope_invalid_or_expired");
  assert.equal(evaluateVcsAgentDelegationAdmission({
    ...readbacks({ allowedScopes: ["mission:accept_delegation"] }),
    verifiedDelegatorPrincipal, targetAgentId: targetId, now
  }).reason, "delegator_scope_not_granted");
});
