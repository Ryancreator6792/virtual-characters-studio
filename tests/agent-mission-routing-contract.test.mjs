import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { evaluateVcsMissionRoute } from "../src/agents/agent-mission-routing-contract.js";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";

const encoder = new TextEncoder();
const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 12, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function createKeys() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const publicKeyPem = "-----BEGIN PUBLIC KEY-----\n" +
    btoa(binary).match(/.{1,64}/g).join("\n") +
    "\n-----END PUBLIC KEY-----";
  return { privateKey: pair.privateKey, publicKeyPem };
}

const keys = await createKeys();
let assertionSequence = 0;

async function principal(id, roleId) {
  const issuedAt = Math.floor(now / 1000);
  const header = encodeJson({ alg: "RS256", typ: "JWT" });
  const claims = encodeJson({
    iss: issuer,
    aud: audience,
    sub: id,
    role: roleId,
    jti: "mission-route-assertion-" + (++assertionSequence),
    iat: issuedAt,
    nbf: issuedAt,
    exp: issuedAt + 120
  });
  const signingInput = header + "." + claims;
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    keys.privateKey,
    encoder.encode(signingInput)
  );
  const token = signingInput + "." + base64Url(new Uint8Array(signature));
  const verified = await verifyVcsAgentPrincipalAssertion({
    token,
    publicKeyPem: keys.publicKeyPem,
    issuer,
    audience,
    now,
    cryptoProvider
  });
  assert.equal(verified.ok, true);
  return verified.principal;
}

const identityRegistryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [
    ["vcs-agent-qa-01", "qa_test_agent", "qa-01"],
    ["vcs-agent-senior-01", "senior_engineering_agent", "senior-01"],
    ["vcs-agent-fixer-01", "specialist_fixer_agent", "fixer-01"],
    ["vcs-agent-qa-02", "qa_test_agent", "qa-02"],
    ["vcs-agent-central-01", "central_intelligence", "central-01"]
  ].map(([agentId, roleId, key]) => ({
    agentId, roleId, status: "active", createdAt: "2026-12-31T00:00:00Z",
    roleBindingVersion: 1, credentialKeyIds: ["credential-" + key], scopes: []
  }))
};

const base = {
  identityRegistryReadback,
  missionId: "mission-001",
  taskId: "task-002",
  targetAgentId: "vcs-agent-senior-01",
  targetRoleId: "senior_engineering_agent",
  findingId: "finding-001"
};

test("routes independent QA findings to Senior Engineering", async () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    sourcePrincipal: await principal("vcs-agent-qa-01", "qa_test_agent")
  });
  assert.equal(result.allowed, true);
  assert.equal(result.route.sourceAgentId, "vcs-agent-qa-01");
  assert.equal(result.route.targetAgentId, "vcs-agent-senior-01");
  assert.equal(result.safety.dispatched, false);
});

test("Senior Engineering routes a diagnosed finding to a specialist fixer", async () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal: await principal("vcs-agent-senior-01", "senior_engineering_agent"),
    targetAgentId: "vcs-agent-fixer-01",
    targetRoleId: "specialist_fixer_agent",
    parentTaskId: "task-001"
  });
  assert.equal(result.allowed, true);
  assert.equal(result.route.parentTaskId, "task-001");
});

test("fixer results return to Senior Engineering rather than directly closing the mission", async () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "specialist_fixer_result_to_senior",
    sourcePrincipal: await principal("vcs-agent-fixer-01", "specialist_fixer_agent"),
    targetAgentId: "vcs-agent-senior-01",
    targetRoleId: "senior_engineering_agent",
    parentTaskId: "task-001",
    findingId: "finding-001"
  });
  assert.equal(result.allowed, true);
});

test("Senior Engineering sends fixes to independent QA for re-verification", async () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_qa_reverification",
    sourcePrincipal: await principal("vcs-agent-senior-01", "senior_engineering_agent"),
    targetAgentId: "vcs-agent-qa-02",
    targetRoleId: "qa_test_agent",
    parentTaskId: "task-001",
    reviewedAgentId: "vcs-agent-fixer-01",
    findingId: "finding-001"
  });
  assert.equal(result.allowed, true);
});

test("Senior Engineering returns the consolidated result to Central Intelligence", async () => {
  const result = evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_final_result_to_central",
    sourcePrincipal: await principal("vcs-agent-senior-01", "senior_engineering_agent"),
    targetAgentId: "vcs-agent-central-01",
    targetRoleId: "central_intelligence",
    parentTaskId: "task-001",
    findingId: "finding-001"
  });
  assert.equal(result.allowed, true);
});

test("rejects forged, self-routed, and unknown-role routes", async () => {
  const verified = await principal("vcs-agent-qa-01", "qa_test_agent");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    sourcePrincipal: { ...verified }
  }).reason, "verified_agent_principal_required");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    sourcePrincipal: verified,
    targetAgentId: verified.id
  }).reason, "self_routing_not_allowed");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    sourcePrincipal: verified,
    targetRoleId: "unknown_role"
  }).reason, "mission_route_target_role_unknown");
});

test("rejects QA bypass, non-fixer targets, and missing finding provenance", async () => {
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal: await principal("vcs-agent-senior-01", "senior_engineering_agent"),
    targetAgentId: "vcs-agent-qa-02",
    targetRoleId: "qa_test_agent",
    parentTaskId: "task-001"
  }).reason, "target_is_not_an_approved_fixer_role");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "qa_finding_to_senior",
    sourcePrincipal: await principal("vcs-agent-qa-01", "qa_test_agent"),
    findingId: null
  }).reason, "mission_route_qa_finding_required");
});

test("requires exact finding provenance for fixer results, QA re-verification, and final reporting", async () => {
  const seniorPrincipal = await principal("vcs-agent-senior-01", "senior_engineering_agent");
  const fixerPrincipal = await principal("vcs-agent-fixer-01", "specialist_fixer_agent");
  assert.equal(evaluateVcsMissionRoute({
    ...base, routeType: "specialist_fixer_result_to_senior",
    sourcePrincipal: fixerPrincipal, targetAgentId: "vcs-agent-senior-01",
    targetRoleId: "senior_engineering_agent", parentTaskId: "task-001",
    findingId: null
  }).reason, "mission_route_qa_finding_required");
  assert.equal(evaluateVcsMissionRoute({
    ...base, routeType: "senior_to_qa_reverification",
    sourcePrincipal: seniorPrincipal, targetAgentId: "vcs-agent-qa-02",
    targetRoleId: "qa_test_agent", parentTaskId: "task-001",
    reviewedAgentId: "vcs-agent-reviewer-01", findingId: null
  }).reason, "mission_route_qa_finding_required");
  assert.equal(evaluateVcsMissionRoute({
    ...base, routeType: "senior_final_result_to_central",
    sourcePrincipal: seniorPrincipal, targetAgentId: "vcs-agent-central-01",
    targetRoleId: "central_intelligence", parentTaskId: "task-001",
    findingId: null
  }).reason, "mission_route_qa_finding_required");
});

test("rejects self-review and missing parent task links", async () => {
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_qa_reverification",
    sourcePrincipal: await principal("vcs-agent-senior-01", "senior_engineering_agent"),
    targetAgentId: "vcs-agent-qa-02",
    targetRoleId: "qa_test_agent",
    parentTaskId: "task-001",
    reviewedAgentId: "vcs-agent-qa-02",
    findingId: "finding-001"
  }).reason, "independent_qa_reviewer_required");
  assert.equal(evaluateVcsMissionRoute({
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal: await principal("vcs-agent-senior-01", "senior_engineering_agent"),
    targetAgentId: "vcs-agent-fixer-01",
    targetRoleId: "specialist_fixer_agent",
    parentTaskId: null
  }).reason, "mission_route_parent_task_required");
});

test("requires verified registry evidence and active role-matched stable targets", async () => {
  const sourcePrincipal = await principal("vcs-agent-senior-01", "senior_engineering_agent");
  const baseRoute = {
    ...base,
    routeType: "senior_to_specialist_fixer",
    sourcePrincipal,
    targetAgentId: "vcs-agent-fixer-01",
    targetRoleId: "specialist_fixer_agent",
    parentTaskId: "task-001"
  };
  assert.equal(evaluateVcsMissionRoute({
    ...baseRoute, identityRegistryReadback: null
  }).reason, "verified_read_only_identity_registry_required");
  assert.equal(evaluateVcsMissionRoute({
    ...baseRoute,
    identityRegistryReadback: { ...identityRegistryReadback,
      integrity: { verified: false, readOnly: true } }
  }).reason, "verified_read_only_identity_registry_required");
  assert.equal(evaluateVcsMissionRoute({
    ...baseRoute, targetAgentId: "vcs-agent-unknown-01"
  }).reason, "mission_route_target_identity_unknown");
  assert.equal(evaluateVcsMissionRoute({
    ...baseRoute,
    identityRegistryReadback: { ...identityRegistryReadback,
      records: identityRegistryReadback.records.map(record =>
        record.agentId === "vcs-agent-fixer-01" ? { ...record, status: "disabled" } : record
      ) }
  }).reason, "mission_route_target_identity_not_active");
  assert.equal(evaluateVcsMissionRoute({
    ...baseRoute,
    identityRegistryReadback: { ...identityRegistryReadback,
      records: identityRegistryReadback.records.map(record =>
        record.agentId === "vcs-agent-fixer-01" ? { ...record, roleId: "debugging_agent" } : record
      ) }
  }).reason, "mission_route_target_identity_role_mismatch");
});
