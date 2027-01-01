import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  verifyVcsAgentPrincipalAssertion
} from "../src/agents/agent-principal-assertion.js";
import {
  validateVcsAgentIdentityRegistry,
  resolveVcsAgentIdentity
} from "../src/agents/agent-identity-registry-contract.js";

const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 12, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const encoder = new TextEncoder();

const activeRecord = {
  agentId: "vcs-agent-0001",
  roleId: "debugging_agent",
  status: "active",
  createdAt: "2026-12-01T00:00:00Z",
  roleBindingVersion: 1,
  credentialKeyIds: ["key-debugger-01"],
  scopes: ["mission:inspect", "task:diagnose"]
};

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function createPrincipal(id = "vcs-agent-0001", roleId = "debugging_agent") {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const publicKeyPem = "-----BEGIN PUBLIC KEY-----\n" +
    btoa(binary).match(/.{1,64}/g).join("\n") +
    "\n-----END PUBLIC KEY-----";
  const issuedAt = Math.floor(now / 1000);
  const header = encodeJson({ alg: "RS256", typ: "JWT" });
  const claims = encodeJson({
    iss: issuer, aud: audience, sub: id, role: roleId,
    jti: "assertion-" + id, iat: issuedAt, nbf: issuedAt, exp: issuedAt + 120
  });
  const input = header + "." + claims;
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, encoder.encode(input)
  );
  const token = input + "." + base64Url(new Uint8Array(signature));
  const verified = await verifyVcsAgentPrincipalAssertion({
    token, publicKeyPem, issuer, audience, now, cryptoProvider
  });
  assert.equal(verified.ok, true);
  return verified.principal;
}

test("registry accepts a valid stable identity record", () => {
  const result = validateVcsAgentIdentityRegistry({ records: [activeRecord] });
  assert.equal(result.ok, true);
  assert.equal(result.records[0].agentId, "vcs-agent-0001");
  assert.equal(result.safety.persisted, false);
});

test("registry rejects missing or malformed records", () => {
  assert.equal(validateVcsAgentIdentityRegistry().reason,
    "agent_identity_registry_records_required");
  assert.equal(validateVcsAgentIdentityRegistry({ records: [{}] }).reason,
    "agent_identity_registry_record_invalid");
});

test("normalized registry snapshots can be validated again without losing null retirement metadata", () => {
  const first = validateVcsAgentIdentityRegistry({ records: [activeRecord] });
  assert.equal(first.ok, true);
  assert.equal(first.records[0].retiredAt, null);
  const second = validateVcsAgentIdentityRegistry({ records: first.records });
  assert.equal(second.ok, true);
  assert.equal(second.records[0].agentId, activeRecord.agentId);
});

test("registry accepts canonical scope identifiers at the contract length boundary", () => {
  const result = validateVcsAgentIdentityRegistry({
    records: [{ ...activeRecord, scopes: ["mission:inspect", "team_qa-01", "a" + "b".repeat(127)] }]
  });
  assert.equal(result.ok, true);
});

test("registry rejects malformed scope identifiers", () => {
  const invalidScopes = ["", "Mission:inspect", ":mission", "mission name",
    "mission/name", "mission.", "a".repeat(129)];
  for (const scope of invalidScopes) {
    const result = validateVcsAgentIdentityRegistry({
      records: [{ ...activeRecord, scopes: [scope] }]
    });
    assert.equal(result.ok, false, "expected invalid scope to be rejected: " + scope);
    assert.equal(result.reason, "agent_identity_registry_record_invalid");
  }
});

test("agent IDs are unique and cannot be duplicated", () => {
  const result = validateVcsAgentIdentityRegistry({
    records: [activeRecord, { ...activeRecord, roleId: "qa_test_agent" }]
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "agent_identity_registry_id_duplicate");
});

test("credential key references cannot belong to different identities", () => {
  const result = validateVcsAgentIdentityRegistry({
    records: [
      activeRecord,
      { ...activeRecord, agentId: "vcs-agent-0002", credentialKeyIds: ["key-debugger-01"] }
    ]
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "agent_identity_credential_key_reused");
});

test("retired identities remain valid tombstones and are not active", async () => {
  const retired = {
    ...activeRecord,
    status: "retired",
    retiredAt: "2026-12-30T00:00:00Z",
    credentialKeyIds: []
  };
  const principal = await createPrincipal();
  const result = validateVcsAgentIdentityRegistry({ records: [retired] });
  assert.equal(result.ok, true);
  assert.equal(resolveVcsAgentIdentity({
    records: [retired], verifiedPrincipal: principal
  }).reason, "agent_identity_not_active");
});

test("verified principal resolves only to matching active registry identity", async () => {
  const principal = await createPrincipal();
  const result = resolveVcsAgentIdentity({
    records: [activeRecord], verifiedPrincipal: principal
  });
  assert.equal(result.ok, true);
  assert.equal(result.identity.agentId, activeRecord.agentId);
  assert.equal(result.identity.roleId, activeRecord.roleId);
  assert.equal(result.safety.executionAuthorized, false);
});

test("unknown identity and role mismatch fail closed", async () => {
  const unknown = await createPrincipal("vcs-agent-9999");
  const mismatch = await createPrincipal("vcs-agent-0001", "qa_test_agent");

  assert.equal(resolveVcsAgentIdentity({
    records: [activeRecord], verifiedPrincipal: unknown
  }).reason, "agent_identity_unknown");

  assert.equal(resolveVcsAgentIdentity({
    records: [activeRecord], verifiedPrincipal: mismatch
  }).reason, "agent_identity_role_mismatch");
});

test("caller-constructed principals cannot resolve as authenticated identities", () => {
  const result = resolveVcsAgentIdentity({
    records: [activeRecord],
    verifiedPrincipal: { authenticated: true, type: "agent",
      id: "vcs-agent-0001", roleId: "debugging_agent" }
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "verified_agent_principal_required");
});

console.log("Agent identity registry contract tests passed.");
