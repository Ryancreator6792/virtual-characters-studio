import test from "node:test";
import assert from "node:assert/strict";
import {
  validateVcsAgentIdentityRegistry,
  resolveVcsAgentIdentity
} from "../src/agents/agent-identity-registry-contract.js";

const activeRecord = {
  agentId: "vcs-agent-0001",
  roleId: "debugging_agent",
  status: "active",
  createdAt: "2026-12-01T00:00:00Z",
  roleBindingVersion: 1,
  credentialKeyIds: ["key-debugger-01"],
  scopes: ["mission:inspect", "task:diagnose"]
};

function verifiedPrincipal(id = "vcs-agent-0001", roleId = "debugging_agent") {
  return Object.freeze({
    authenticated: true,
    type: "agent",
    id,
    roleId
  });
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

test("retired identities remain valid tombstones and are not active", () => {
  const retired = {
    ...activeRecord,
    status: "retired",
    retiredAt: "2026-12-30T00:00:00Z",
    credentialKeyIds: []
  };
  const result = validateVcsAgentIdentityRegistry({ records: [retired] });
  assert.equal(result.ok, true);
  assert.equal(resolveVcsAgentIdentity({
    records: [retired],
    verifiedPrincipal: verifiedPrincipal()
  }).reason, "agent_identity_not_active");
});

test("verified principal resolves only to matching active registry identity", () => {
  const result = resolveVcsAgentIdentity({
    records: [activeRecord],
    verifiedPrincipal: verifiedPrincipal()
  });
  assert.equal(result.ok, true);
  assert.equal(result.identity.agentId, activeRecord.agentId);
  assert.equal(result.identity.roleId, activeRecord.roleId);
  assert.equal(result.safety.executionAuthorized, false);
});

test("unknown identity and role mismatch fail closed", () => {
  assert.equal(resolveVcsAgentIdentity({
    records: [activeRecord],
    verifiedPrincipal: verifiedPrincipal("vcs-agent-9999")
  }).reason, "agent_identity_unknown");

  assert.equal(resolveVcsAgentIdentity({
    records: [activeRecord],
    verifiedPrincipal: verifiedPrincipal("vcs-agent-0001", "qa_test_agent")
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
