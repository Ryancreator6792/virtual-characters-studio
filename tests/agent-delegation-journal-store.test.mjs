import test from "node:test";
import assert from "node:assert/strict";
import {
  createVcsAgentDelegationHandoff,
  listVcsAgentDelegationHandoffs
} from "../src/agents/agent-delegation-journal-store.js";
import { createVcsVerifiedAgentPrincipalForTest } from "../src/agents/agent-principal-assertion.js";

function createDb() {
  const rows = [];
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("WHERE mission_id = ? AND idempotency_key = ?")) {
            return rows.find(row => row.mission_id === values[0] &&
              row.idempotency_key === values[1]) ?? null;
          }
          return null;
        },
        async all() {
          return { results: rows.filter(row => row.mission_id === values[0]) };
        },
        _sql: sql, _values: () => values
      };
    },
    async batch(statements) {
      for (const statement of statements) {
        const [handoffId, missionId, rootMissionId, parentTaskId,
          delegatorAgentId, delegatorRoleId, roleVersion, targetAgentId,
          targetRoleId, delegatorScope, targetScope, key, reason] = statement._values();
        if (rows.some(row => row.mission_id === missionId && row.idempotency_key === key)) continue;
        rows.push({
          handoff_id: handoffId, mission_id: missionId, root_mission_id: rootMissionId,
          parent_task_id: parentTaskId, delegator_agent_id: delegatorAgentId,
          delegator_role_id: delegatorRoleId, delegator_role_binding_version: roleVersion,
          target_agent_id: targetAgentId, target_role_id: targetRoleId,
          delegator_scope: delegatorScope, target_scope: targetScope,
          idempotency_key: key, reason_code: reason, state: "admitted",
          created_at: "2026-12-31 00:00:00"
        });
      }
    }
  };
  return db;
}

const registryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [
    { agentId: "vcs-agent-senior-001", roleId: "senior_engineering_agent",
      roleBindingVersion: 1, status: "active", scopes: ["mission:delegate"] },
    { agentId: "vcs-agent-fixer-001", roleId: "debugging_agent",
      roleBindingVersion: 1, status: "active", scopes: ["mission:accept_delegation"] }
  ]
};
const missionReadback = {
  integrity: { verified: true, readOnly: true },
  mission: { missionId: "mission-001", rootMissionId: "root-001", status: "active",
    expiresAt: 1_900_000_000_000,
    authorizedAgentIds: ["vcs-agent-senior-001", "vcs-agent-fixer-001"],
    allowedScopes: ["mission:delegate", "mission:accept_delegation"] }
};
const principal = createVcsVerifiedAgentPrincipalForTest({
  agentId: "vcs-agent-senior-001", roleId: "senior_engineering_agent",
  roleBindingVersion: 1, issuer: "vcs-test", audience: "vcs-agent-workforce",
  subject: "vcs-agent-senior-001", jti: "journal-test-token-001",
  issuedAt: 1_800_000_000, expiresAt: 1_900_000_000
});
const uuidProvider = { randomUUID: () => "00000000-0000-4000-8000-000000000009" };
function input(db = createDb()) {
  return { db, registryReadback, verifiedDelegatorPrincipal: principal, missionReadback,
    targetAgentId: "vcs-agent-fixer-001", parentTaskId: "diagnose-root-cause",
    idempotencyKey: "mission-001:fixer:diagnose-root-cause",
    now: 1_850_000_000_000, cryptoProvider: uuidProvider };
}

test("persists an admitted delegation handoff without dispatch or execution", async () => {
  const db = createDb();
  const result = await createVcsAgentDelegationHandoff(input(db));
  assert.equal(result.created, true);
  assert.equal(result.handoff.missionId, "mission-001");
  assert.equal(result.handoff.rootMissionId, "root-001");
  assert.equal(result.handoff.delegatorAgentId, "vcs-agent-senior-001");
  assert.equal(result.handoff.targetAgentId, "vcs-agent-fixer-001");
  assert.equal(result.handoff.state, "admitted");
  assert.deepEqual(result.safety, {
    admitted: true, dispatched: false, assigned: false,
    executed: false, externalProviderCalls: false
  });
  const readback = await listVcsAgentDelegationHandoffs({ db, missionId: "mission-001" });
  assert.equal(readback.handoffCount, 1);
  assert.equal(readback.integrity.verified, true);
});

test("reuses an identical handoff idempotently", async () => {
  const db = createDb();
  const first = await createVcsAgentDelegationHandoff(input(db));
  const replay = await createVcsAgentDelegationHandoff(input(db));
  assert.equal(first.created, true);
  assert.equal(replay.reused, true);
  assert.equal(replay.handoff.handoffId, first.handoff.handoffId);
});

test("rejects conflicting idempotency reuse", async () => {
  const db = createDb();
  await createVcsAgentDelegationHandoff(input(db));
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(db), reasonCode: "different_reason"
  }), /Idempotency key conflict/);
});

test("fails closed for unverified principal, mission, registry, and unauthorized target", async () => {
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(), verifiedDelegatorPrincipal: { ...principal }
  }), /verified_delegator_principal_required/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(), missionReadback: { ...missionReadback, integrity: { verified: false, readOnly: true } }
  }), /verified_read_only_mission_envelope_required/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(), registryReadback: { ...registryReadback, integrity: { verified: false, readOnly: true } }
  }), /verified_read_only_identity_registry_required/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(), targetAgentId: "vcs-agent-unknown-001"
  }), /target_not_authorized_for_mission/);
});

test("rejects expired missions and self-delegation", async () => {
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(), now: 2_000_000_000_000
  }), /mission_envelope_invalid_or_expired/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...input(), targetAgentId: "vcs-agent-senior-001"
  }), /self_delegation_prohibited/);
});
