import test from "node:test";
import assert from "node:assert/strict";
import {
  readVcsAgentRuntimeBindingSnapshot,
  registerVcsAgentRuntimeBinding
} from "../src/agents/agent-runtime-binding-store.js";

const stableId = "vcs-agent-technology-operator-01";
const roleId = "debugging_agent";
const runtimeAgentId = "technology_operator";
const identityRegistryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [{
    agentId: stableId, roleId, status: "active",
    createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
    credentialKeyIds: ["key-technology-operator-01"], scopes: ["mission:delegate"]
  }]
};
const binding = {
  agentId: stableId, runtimeAgentId, roleId,
  identityRoleBindingVersion: 1, status: "active",
  createdAt: "2026-12-31T00:00:00Z"
};

function createDb(initial = [], lifecycle = []) {
  const stored = [...initial];
  const events = [...lifecycle];
  return {
    stored,
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async all() { return { results: (sql.includes('agent_runtime_binding_events') ? events : stored).map(row => ({ ...row })) }; },
        async run() {
          stored.push({
            agent_id: values[0], runtime_agent_id: values[1], role_id: values[2],
            identity_role_binding_version: values[3], status: values[4], created_at: values[5]
          });
          return { success: true };
        }
      };
    }
  };
}

test("registers an explicitly validated immutable runtime binding", async () => {
  const db = createDb();
  const result = await registerVcsAgentRuntimeBinding({
    db, identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true }, records: [] },
    binding
  });
  assert.equal(result.created, true);
  assert.equal(result.binding.agentId, stableId);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(db.stored.length, 1);
});

test("rejects unverified snapshots and duplicate identity or runtime agent bindings", async () => {
  const db = createDb();
  await assert.rejects(registerVcsAgentRuntimeBinding({
    db, identityRegistryReadback,
    bindingReadback: { integrity: { verified: false, readOnly: true }, records: [] },
    binding
  }), /Runtime binding admission denied/);
  await assert.rejects(registerVcsAgentRuntimeBinding({
    db, identityRegistryReadback,
    bindingReadback: { integrity: { verified: true, readOnly: true }, records: [binding] },
    binding
  }), /agent_runtime_binding_stable_id_duplicate/);
});

test("reads and validates durable bindings against the identity registry", async () => {
  const db = createDb([{
    agent_id: stableId, runtime_agent_id: runtimeAgentId, role_id: roleId,
    identity_role_binding_version: 1, status: "active",
    created_at: "2026-12-31T00:00:00Z"
  }]);
  const result = await readVcsAgentRuntimeBindingSnapshot({ db, identityRegistryReadback });
  assert.equal(result.integrity.verified, true);
  assert.equal(result.records[0].runtimeAgentId, runtimeAgentId);
  assert.equal(result.safety.executionAuthorized, false);
});

test("fails closed when persisted binding does not match registered identity role", async () => {
  const db = createDb([{
    agent_id: stableId, runtime_agent_id: runtimeAgentId, role_id: "qa_test_agent",
    identity_role_binding_version: 1, status: "active",
    created_at: "2026-12-31T00:00:00Z"
  }]);
  await assert.rejects(
    readVcsAgentRuntimeBindingSnapshot({ db, identityRegistryReadback }),
    /Stored agent runtime binding registry is invalid/
  );
});

test("projects append-only lifecycle events into the effective binding status", async () => {
  const db = createDb([{
    agent_id: stableId, runtime_agent_id: runtimeAgentId, role_id: roleId,
    identity_role_binding_version: 1, status: "active",
    created_at: "2026-12-31T00:00:00Z"
  }], [{
    event_id: "event-1", agent_id: stableId, event_sequence: 1,
    event_type: "status_changed", status: "disabled", actor: "vcs-agent-owner",
    reason_code: "security_review", created_at: "2026-12-31T01:00:00Z"
  }]);
  const result = await readVcsAgentRuntimeBindingSnapshot({ db, identityRegistryReadback });
  assert.equal(result.records[0].status, "disabled");
  assert.equal(result.safety.lifecycleEventsProjected, true);
  assert.equal(result.safety.executionAuthorized, false);
});

test("fails closed on lifecycle sequence gaps and events after retirement", async () => {
  const row = {
    agent_id: stableId, runtime_agent_id: runtimeAgentId, role_id: roleId,
    identity_role_binding_version: 1, status: "active",
    created_at: "2026-12-31T00:00:00Z"
  };
  const event = {
    event_id: "event-1", agent_id: stableId, event_sequence: 2,
    event_type: "status_changed", status: "disabled", actor: "vcs-agent-owner",
    reason_code: "security_review", created_at: "2026-12-31T01:00:00Z"
  };
  await assert.rejects(
    readVcsAgentRuntimeBindingSnapshot({ db: createDb([row], [event]), identityRegistryReadback }),
    /lifecycle sequence is invalid/
  );
  const retired = [
    { ...event, event_sequence: 1, status: "retired" },
    { ...event, event_id: "event-2", event_sequence: 2, status: "disabled" }
  ];
  await assert.rejects(
    readVcsAgentRuntimeBindingSnapshot({ db: createDb([row], retired), identityRegistryReadback }),
    /lifecycle transition is invalid/
  );
});
