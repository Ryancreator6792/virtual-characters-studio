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

function createDb(initial = [], lifecycle = [], identityEvents = []) {
  const stored = [...initial];
  const events = [...lifecycle];
  const identities = [{
    agent_id: stableId, initial_role_id: roleId,
    created_at: "2026-12-30T00:00:00Z", created_by: "vcs-agent-central-intelligence"
  }];
  const credentials = [{
    credential_key_id: "key-technology-operator-01", agent_id: stableId,
    algorithm: "RS256", public_key_fingerprint: "a".repeat(64),
    registered_at: "2026-12-30T00:00:30Z", registered_by: "central_intelligence"
  }];
  return {
    stored,
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async all() {
          let source = stored;
          if (sql.includes("FROM agent_runtime_binding_events")) source = events;
          else if (sql.includes("FROM agent_identity_registry")) source = identities;
          else if (sql.includes("FROM agent_identity_credentials")) source = credentials;
          else if (sql.includes("FROM agent_identity_events")) source = identityEvents;
          return { results: source.map(row => ({ ...row })) };
        },
        async run() {
          if (sql.includes("INSERT INTO agent_runtime_bindings")) {
            const [agentId, runtimeId, role, version, status, createdAt,
              identityId, expectedRole, expectedVersion, duplicateAgent, duplicateRuntime] = values;
            const identity = identities.find(row => row.agent_id === identityId);
            const roleEvents = identityEvents.filter(row =>
              row.agent_id === identityId && row.event_type === "role_bound");
            const statusEvents = identityEvents.filter(row =>
              row.agent_id === identityId && row.event_type === "status_changed");
            const latestRole = roleEvents.at(-1);
            const latestStatus = statusEvents.at(-1);
            const currentRole = latestRole?.role_id ?? identity?.initial_role_id;
            const currentVersion = latestRole?.role_binding_version ?? 1;
            const currentStatus = latestStatus?.status ?? "active";
            if (!identity || currentRole !== expectedRole ||
                currentVersion !== expectedVersion || currentStatus !== "active" ||
                stored.some(row => row.agent_id === duplicateAgent ||
                  row.runtime_agent_id === duplicateRuntime)) {
              return { success: true, meta: { changes: 0 } };
            }
            stored.push({
              agent_id: agentId, runtime_agent_id: runtimeId, role_id: role,
              identity_role_binding_version: version, status, created_at: createdAt
            });
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        }
      };
    }
  };
}

test("registers a binding from fresh database-authoritative snapshots", async () => {
  const db = createDb();
  const result = await registerVcsAgentRuntimeBinding({ db, binding });
  assert.equal(result.created, true);
  assert.equal(result.binding.agentId, stableId);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(result.safety.databaseAuthoritativeReadback, true);
  assert.equal(db.stored.length, 1);
});

test("ignores forged caller snapshots and rejects a database duplicate", async () => {
  const db = createDb([{
    agent_id: stableId, runtime_agent_id: runtimeAgentId, role_id: roleId,
    identity_role_binding_version: 1, status: "active",
    created_at: "2026-12-31T00:00:00Z"
  }]);
  await assert.rejects(
    registerVcsAgentRuntimeBinding({
      db, binding,
      identityRegistryReadback: { integrity: { verified: true, readOnly: true }, records: [] },
      bindingReadback: { integrity: { verified: true, readOnly: true }, records: [] }
    }),
    /Runtime binding admission denied: agent_runtime_binding_stable_id_duplicate/
  );
});

test("rejects registration when the durable identity role or lifecycle changed", async () => {
  const db = createDb([], [], [{
    agent_id: stableId, event_sequence: 1, event_type: "role_bound",
    role_id: "qa_test_agent", role_binding_version: 2,
    actor: "vcs-agent-central-intelligence", reason_code: "role_review",
    created_at: "2026-12-31T00:30:00Z"
  }]);
  await assert.rejects(
    registerVcsAgentRuntimeBinding({ db, binding }),
    /Runtime binding admission denied/
  );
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
