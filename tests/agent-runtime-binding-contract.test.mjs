import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import {
  resolveVcsAgentRuntimeBinding,
  validateVcsAgentRuntimeBindings
} from "../src/agents/agent-runtime-binding-contract.js";

const encoder = new TextEncoder();
const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 15, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const stableId = "vcs-agent-technology-operator-01";
const roleId = "debugging_agent";
const runtimeAgentId = "technology_operator";

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}
function jsonSegment(value) { return base64Url(encoder.encode(JSON.stringify(value))); }

async function verifiedPrincipal() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const pem = ["-----BEGIN PUBLIC KEY-----", ...btoa(binary).match(/.{1,64}/g),
    "-----END PUBLIC KEY-----"].join(String.fromCharCode(10));
  const issuedAt = Math.floor(now / 1000);
  const input = jsonSegment({ alg: "RS256", typ: "JWT" }) + "." + jsonSegment({
    iss: issuer, aud: audience, sub: stableId, role: roleId,
    jti: "runtime-binding-contract-test-01", iat: issuedAt,
    nbf: issuedAt, exp: issuedAt + 180
  });
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, encoder.encode(input)
  );
  const result = await verifyVcsAgentPrincipalAssertion({
    token: input + "." + base64Url(new Uint8Array(signature)),
    trustedPublicKey: pem, trustedIssuer: issuer, trustedAudience: audience,
    now, cryptoProvider
  });
  assert.equal(result.ok, true);
  return result.principal;
}

const identityRegistryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [{
    agentId: stableId, roleId, status: "active",
    createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
    credentialKeyIds: ["key-technology-operator-01"],
    scopes: ["mission:delegate", "mission:accept_delegation"]
  }]
};
const bindingReadback = {
  integrity: { verified: true, readOnly: true },
  records: [{
    agentId: stableId, runtimeAgentId, roleId,
    identityRoleBindingVersion: 1, status: "active",
    createdAt: "2026-12-31T00:00:00Z"
  }]
};

test("validates an explicit stable identity to runtime agent binding", () => {
  const result = validateVcsAgentRuntimeBindings({ identityRegistryReadback, bindingReadback });
  assert.equal(result.ok, true);
  assert.equal(result.bindings[0].runtimeAgentId, runtimeAgentId);
  assert.equal(result.safety.taskAssigned, false);
  assert.equal(result.safety.executionAuthorized, false);
});

test("resolves only a verified principal through the explicit binding", async () => {
  const result = await resolveVcsAgentRuntimeBinding({
    identityRegistryReadback, bindingReadback,
    verifiedPrincipal: await verifiedPrincipal()
  });
  assert.equal(result.ok, true);
  assert.equal(result.binding.agentId, stableId);
  assert.equal(result.runtimeAgent.id, runtimeAgentId);
  assert.equal(result.safety.taskDispatched, false);
});

test("rejects missing, unverified, and mismatched binding snapshots", () => {
  assert.equal(validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: { integrity: { verified: false, readOnly: true }, records: [] }
  }).reason, "verified_read_only_runtime_binding_snapshot_required");
  assert.equal(validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true }, records: [{
      ...bindingReadback.records[0], roleId: "qa_test_agent"
    }] }
  }).reason, "agent_runtime_binding_identity_role_version_mismatch");
  assert.equal(validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true }, records: [{
      ...bindingReadback.records[0], runtimeAgentId: "creative_director"
    }] }
  }).reason, "agent_runtime_binding_role_contract_mismatch");
});

test("rejects duplicate stable or runtime identities and inactive bindings", () => {
  assert.equal(validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true },
      records: [bindingReadback.records[0], bindingReadback.records[0]] }
  }).reason, "agent_runtime_binding_stable_id_duplicate");
  assert.equal(validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true },
      records: [{ ...bindingReadback.records[0], status: "disabled" }] }
  }).ok, true);
});

test("fails closed when a principal has no explicit runtime binding", async () => {
  const principal = await verifiedPrincipal();
  const result = await resolveVcsAgentRuntimeBinding({
    identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true }, records: [] },
    verifiedPrincipal: principal
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "agent_runtime_binding_not_registered");
});
