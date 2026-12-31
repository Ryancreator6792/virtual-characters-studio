import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import { evaluateVcsDelegatedStableAssignmentAdmission } from "../src/agents/agent-delegated-stable-assignment-admission.js";

const encoder = new TextEncoder();
const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 18, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const delegatorId = "vcs-agent-senior-engineering-01";
const targetId = "vcs-agent-specialist-fixer-01";
const handoffId = "00000000-0000-4000-8000-000000000009";
function base64Url(bytes) { return Buffer.from(bytes).toString("base64url"); }
function jsonSegment(value) { return base64Url(encoder.encode(JSON.stringify(value))); }

async function verifiedPrincipal() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const newline = String.fromCharCode(10);
  const pem = ["-----BEGIN PUBLIC KEY-----", ...btoa(binary).match(/.{1,64}/g),
    "-----END PUBLIC KEY-----"].join(newline);
  const issuedAt = Math.floor(now / 1000);
  const input = jsonSegment({ alg: "RS256", typ: "JWT" }) + "." + jsonSegment({
    iss: issuer, aud: audience, sub: delegatorId, role: "senior_engineering_agent",
    jti: "delegated-assignment-test", iat: issuedAt, nbf: issuedAt, exp: issuedAt + 180
  });
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, encoder.encode(input));
  const result = await verifyVcsAgentPrincipalAssertion({
    token: input + "." + base64Url(new Uint8Array(signature)),
    publicKeyPem: pem, issuer, audience, now, cryptoProvider
  });
  assert.equal(result.ok, true, result.reason);
  return result.principal;
}

const identityRegistryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [
    { agentId: delegatorId, roleId: "senior_engineering_agent", status: "active",
      createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["key-senior-01"], scopes: ["mission:delegate"] },
    { agentId: targetId, roleId: "debugging_agent", status: "active",
      createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["key-fixer-01"], scopes: ["mission:accept_delegation"] }
  ]
};
const bindingReadback = {
  integrity: { verified: true, readOnly: true },
  records: [{ agentId: targetId, runtimeAgentId: "technology_operator",
    roleId: "debugging_agent", identityRoleBindingVersion: 1,
    status: "active", createdAt: "2026-12-31T00:00:00Z" }]
};
const readinessReadback = {
  safety: { readOnly: true, automaticAssignment: false, automaticExecution: false },
  decisions: [{ taskId: "diagnose-root-cause",
    readiness: "candidate_ready_for_assignment_review",
    candidateAgentIds: ["technology_operator"] }]
};
const missionReadback = {
  integrity: { verified: true, readOnly: true },
  mission: { missionId: "mission-001", rootMissionId: "root-001", status: "active",
    expiresAt: now + 60_000, authorizedAgentIds: [delegatorId, targetId],
    allowedScopes: ["mission:delegate", "mission:accept_delegation"] }
};
const handoff = {
  handoffId, missionId: "mission-001", rootMissionId: "root-001",
  parentTaskId: "diagnose-root-cause", delegatorAgentId: delegatorId,
  delegatorRoleId: "senior_engineering_agent", delegatorRoleBindingVersion: 1,
  targetAgentId: targetId, targetRoleId: "debugging_agent",
  targetRoleBindingVersion: 1,
  delegatorScope: "mission:delegate", targetScope: "mission:accept_delegation",
  state: "admitted"
};
const handoffReadback = { integrity: { verified: true, readOnly: true }, handoffs: [handoff] };
async function input(overrides = {}) {
  return { identityRegistryReadback, bindingReadback, readinessReadback,
    missionReadback, handoffReadback, handoffId, taskId: "diagnose-root-cause",
    targetAgentId: targetId, verifiedDelegatorPrincipal: await verifiedPrincipal(),
    now, ...overrides };
}

test("joins a persisted handoff to revalidated stable assignment admission", async () => {
  const result = evaluateVcsDelegatedStableAssignmentAdmission(await input());
  assert.equal(result.admitted, true);
  assert.equal(result.handoffId, handoffId);
  assert.equal(result.missionId, "mission-001");
  assert.equal(result.rootMissionId, "root-001");
  assert.equal(result.parentTaskId, "diagnose-root-cause");
  assert.equal(result.delegatorAgentId, delegatorId);
  assert.equal(result.stableAgentId, targetId);
  assert.equal(result.runtimeAgentId, "technology_operator");
  assert.equal(result.safety.persistedHandoffMatched, true);
  assert.equal(result.safety.orchestrationAssignmentPersisted, false);
  assert.equal(result.safety.executionAuthorized, false);
});

test("rejects missing, duplicate, and context-mismatched handoffs", async () => {
  const base = await input();
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback, handoffs: [] }
  }).reason, "delegation_handoff_not_found_or_ambiguous");
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback, handoffs: [handoff, handoff] }
  }).reason, "delegation_handoff_not_found_or_ambiguous");
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, taskId: "different-task"
  }).reason, "delegation_handoff_context_mismatch");
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, missionReadback: { ...missionReadback,
      mission: { ...missionReadback.mission, missionId: "different-mission" } }
  }).reason, "delegation_handoff_context_mismatch");
});

test("rejects identity, role, and root-mission drift in the handoff", async () => {
  const base = await input();
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback,
      handoffs: [{ ...handoff, delegatorRoleBindingVersion: 2 }] }
  }).reason, "delegation_handoff_identity_or_role_mismatch");
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback,
      handoffs: [{ ...handoff, targetRoleId: "quality_reviewer" }] }
  }).reason, "delegation_handoff_identity_or_role_mismatch");
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback,
      handoffs: [{ ...handoff, targetRoleBindingVersion: 2 }] }
  }).reason, "delegation_handoff_identity_or_role_mismatch");
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback,
      handoffs: [{ ...handoff, rootMissionId: "foreign-root" }] }
  }).reason, "delegation_handoff_root_mission_mismatch");
});

test("fails closed on unverified journal, stale readiness, and expired mission", async () => {
  const base = await input();
  assert.equal(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, handoffReadback: { ...handoffReadback,
      integrity: { verified: false, readOnly: true } }
  }).reason, "verified_read_only_delegation_journal_required");
  assert.match(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, readinessReadback: { ...readinessReadback,
      decisions: [{ ...readinessReadback.decisions[0], candidateAgentIds: ["quality_reviewer"] }] }
  }).reason, /^stable_assignment_revalidation_denied:/);
  assert.match(evaluateVcsDelegatedStableAssignmentAdmission({
    ...base, missionReadback: { ...missionReadback,
      mission: { ...missionReadback.mission, expiresAt: now } }
  }).reason, /^delegation_revalidation_denied:/);
});
