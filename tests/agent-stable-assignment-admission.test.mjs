import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import { evaluateVcsStableAgentAssignmentAdmission } from "../src/agents/agent-stable-assignment-admission.js";

const encoder = new TextEncoder();
const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 16, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const targetId = "vcs-agent-debugger-001";
const delegatorId = "vcs-agent-senior-engineer-001";

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/=/g, "").replace(/\\+/g, "-").replace(/\\//g, "_");
}
function jsonSegment(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}
async function verifiedPrincipal(id = delegatorId, role = "senior_engineering_agent") {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const pem = "-----BEGIN PUBLIC KEY-----\\n" +
    btoa(binary).match(/.{1,64}/g).join("\\n") + "\\n-----END PUBLIC KEY-----";
  const issuedAt = Math.floor(now / 1000);
  const input = jsonSegment({ alg: "RS256", typ: "JWT" }) + "." + jsonSegment({
    iss: issuer, aud: audience, sub: id, role, jti: "stable-assignment-" + id,
    iat: issuedAt, nbf: issuedAt, exp: issuedAt + 180
  });
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, encoder.encode(input)
  );
  const result = await verifyVcsAgentPrincipalAssertion({
    token: input + "." + base64Url(new Uint8Array(signature)),
    publicKeyPem: pem, issuer, audience, now, cryptoProvider
  });
  assert.equal(result.ok, true);
  return result.principal;
}

const targetIdentity = {
  agentId: targetId, roleId: "debugging_agent", status: "active",
  createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
  credentialKeyIds: ["key-debugger-1"], scopes: ["mission:accept_delegation"]
};
const delegatorIdentity = {
  agentId: delegatorId, roleId: "senior_engineering_agent", status: "active",
  createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
  credentialKeyIds: ["key-senior-1"], scopes: ["mission:delegate"]
};
const identityRegistryReadback = {
  records: [targetIdentity, delegatorIdentity], integrity: { verified: true, readOnly: true }
};
const binding = {
  agentId: targetId, runtimeAgentId: "technology_operator",
  roleId: targetIdentity.roleId, identityRoleBindingVersion: 1,
  status: "active", createdAt: "2026-12-31T00:00:00Z"
};
const bindingReadback = {
  records: [binding], integrity: { verified: true, readOnly: true }
};
const readinessReadback = {
  decisions: [{
    taskId: "diagnose", readiness: "candidate_ready_for_assignment_review",
    candidateAgentIds: ["technology_operator"]
  }],
  safety: { readOnly: true, automaticAssignment: false, automaticExecution: false }
};
async function input(overrides = {}) {
  return {
    identityRegistryReadback, bindingReadback, readinessReadback,
    taskId: "diagnose", targetAgentId: targetId,
    verifiedDelegatorPrincipal: await verifiedPrincipal(), ...overrides
  };
}

test("resolves stable identity through explicit binding and verified delegator", async () => {
  const result = evaluateVcsStableAgentAssignmentAdmission(await input());
  assert.equal(result.ok, true);
  assert.equal(result.stableAgentId, targetId);
  assert.equal(result.delegatorAgentId, delegatorId);
  assert.equal(result.runtimeAgentId, "technology_operator");
  assert.equal(result.safety.delegatorCryptographicallyVerified, true);
  assert.equal(result.safety.assignmentPersisted, false);
  assert.equal(result.safety.executionAuthorized, false);
});

test("rejects forged principals and unknown, inactive, or unbound identities", async () => {
  const base = await input();
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, verifiedDelegatorPrincipal: { ...base.verifiedDelegatorPrincipal }
  }).reason, "verified_delegator_principal_required");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, targetAgentId: "vcs-agent-unknown-001"
  }).reason, "stable_agent_identity_unknown");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, identityRegistryReadback: { ...identityRegistryReadback,
      records: [targetIdentity, { ...delegatorIdentity, status: "disabled" }] }
  }).reason, "agent_identity_not_active");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, bindingReadback: { ...bindingReadback, records: [] }
  }).reason, "stable_agent_runtime_binding_missing");
});

test("rejects role-version mismatch and non-candidate runtime bindings", async () => {
  const base = await input();
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, bindingReadback: { ...bindingReadback,
      records: [{ ...binding, identityRoleBindingVersion: 2 }] }
  }).reason, "agent_runtime_binding_identity_role_version_mismatch");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, readinessReadback: { ...readinessReadback, decisions: [{
      ...readinessReadback.decisions[0], candidateAgentIds: ["quality_reviewer"]
    }] }
  }).reason, "bound_runtime_agent_not_a_task_candidate");
});

test("rejects unauthorized role paths, self-assignment, and unverified snapshots", async () => {
  const qaId = "vcs-agent-qa-lead-001";
  const qaIdentity = {
    agentId: qaId, roleId: "qa_independent_verification_lead", status: "active",
    createdAt: "2026-12-31T00:00:00Z", roleBindingVersion: 1,
    credentialKeyIds: ["key-qa-1"], scopes: ["mission:delegate"]
  };
  const qaPrincipal = await verifiedPrincipal(qaId, "qa_independent_verification_lead");
  const base = await input();
  assert.match(evaluateVcsStableAgentAssignmentAdmission({
    ...base, identityRegistryReadback: { ...identityRegistryReadback,
      records: [...identityRegistryReadback.records, qaIdentity] },
    verifiedDelegatorPrincipal: qaPrincipal
  }).reason, /^organizational_delegation_denied:/);
  const selfPrincipal = await verifiedPrincipal(targetId, "debugging_agent");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, verifiedDelegatorPrincipal: selfPrincipal
  }).reason, "stable_agent_self_assignment_denied");
  assert.equal(evaluateVcsStableAgentAssignmentAdmission({
    ...base, bindingReadback: { ...bindingReadback,
      integrity: { verified: false, readOnly: true } }
  }).reason, "verified_read_only_runtime_binding_snapshot_required");
});
