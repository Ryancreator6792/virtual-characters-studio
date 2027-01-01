import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import {
  appendVcsAgentMissionRoute,
  listVcsAgentMissionRoutes
} from "../src/agents/agent-mission-route-journal-store.js";

const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 18, 0, 0);
const encoder = new TextEncoder();
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const sourceId = "vcs-agent-qa-01";
const targetId = "vcs-agent-senior-01";

function b64url(bytes) {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
    .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function segment(value) { return b64url(encoder.encode(JSON.stringify(value))); }

async function createPrincipal() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const pemBody = btoa(Array.from(spki, byte => String.fromCharCode(byte)).join(""))
    .match(/.{1,64}/g).join("\n");
  const pem = "-----BEGIN PUBLIC KEY-----\n" + pemBody + "\n-----END PUBLIC KEY-----";
  const issuedAt = Math.floor(now / 1000);
  const input = segment({ alg: "RS256", typ: "JWT" }) + "." + segment({
    iss: issuer, aud: audience, sub: sourceId, role: "qa_test_agent",
    jti: "route-journal-assertion-01", iat: issuedAt, nbf: issuedAt, exp: issuedAt + 120
  });
  const signature = await cryptoProvider.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, encoder.encode(input)
  );
  const verified = await verifyVcsAgentPrincipalAssertion({
    token: input + "." + b64url(new Uint8Array(signature)),
    publicKeyPem: pem, issuer, audience, now, cryptoProvider
  });
  assert.equal(verified.ok, true);
  return verified.principal;
}

function createDb({ simulateSequenceConflict = false, simulateIdempotencyConflict = false,
  simulateConflictingIdempotencyPayload = false } = {}) {
  const rows = [];
  let sequenceConflictInjected = false;
  let idempotencyConflictInjected = false;
  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() {
          if (sql.includes("idempotency_key = ?")) {
            return rows.find(row => row.mission_id === args[0] &&
              row.idempotency_key === args[1]) ?? null;
          }
          if (sql.includes("MAX(route_sequence)")) {
            return { last_sequence: rows.filter(row => row.mission_id === args[0])
              .reduce((max, row) => Math.max(max, row.route_sequence), 0) };
          }
          return null;
        },
        async all() {
          return { results: rows.filter(row => row.mission_id === args[0])
            .sort((a, b) => a.route_sequence - b.route_sequence) };
        },
        values: () => args,
        sql
      };
    },
    async batch(statements) {
      if (simulateIdempotencyConflict && !idempotencyConflictInjected) {
        idempotencyConflictInjected = true;
        const [, missionId, rootMissionId, sequence, routeType, taskId,
          parentTaskId, sourceAgentId, sourceRoleId, sourceVersion, targetAgentId,
          targetRoleId, targetVersion, findingId, reviewedAgentId, key] = statements[0].values();
        rows.push({
          route_id: "00000000-0000-4000-8000-000000000998",
          mission_id: missionId, root_mission_id: rootMissionId,
          route_sequence: sequence, route_type: routeType,
          task_id: simulateConflictingIdempotencyPayload ? "concurrent-different-task" : taskId,
          parent_task_id: parentTaskId, source_agent_id: sourceAgentId,
          source_role_id: sourceRoleId, source_role_binding_version: sourceVersion,
          target_agent_id: targetAgentId, target_role_id: targetRoleId,
          target_role_binding_version: targetVersion, finding_id: findingId,
          reviewed_agent_id: reviewedAgentId, idempotency_key: key,
          created_at: "2026-12-31 18:00:00"
        });
        throw new Error("UNIQUE constraint failed: agent_mission_route_journal.mission_id, agent_mission_route_journal.idempotency_key");
      }
      if (simulateSequenceConflict && !sequenceConflictInjected) {
        sequenceConflictInjected = true;
        const [routeId, missionId, rootMissionId, , routeType, taskId,
          parentTaskId, sourceAgentId, sourceRoleId, sourceVersion, targetAgentId,
          targetRoleId, targetVersion, findingId, reviewedAgentId] = statements[0].values();
        rows.push({
          route_id: "00000000-0000-4000-8000-000000000999",
          mission_id: missionId, root_mission_id: rootMissionId,
          route_sequence: 1, route_type: routeType, task_id: taskId,
          parent_task_id: parentTaskId, source_agent_id: sourceAgentId,
          source_role_id: sourceRoleId, source_role_binding_version: sourceVersion,
          target_agent_id: targetAgentId, target_role_id: targetRoleId,
          target_role_binding_version: targetVersion, finding_id: findingId,
          reviewed_agent_id: reviewedAgentId, idempotency_key: "concurrent-route",
          created_at: "2026-12-31 18:00:00"
        });
        throw new Error("mission route sequence is not contiguous");
      }
      for (const statement of statements) {
        const [routeId, missionId, rootMissionId, sequence, routeType, taskId,
          parentTaskId, sourceAgentId, sourceRoleId, sourceVersion, targetAgentId,
          targetRoleId, targetVersion, findingId, reviewedAgentId, key] = statement.values();
        if (rows.some(row => row.mission_id === missionId &&
            row.idempotency_key === key)) continue;
        rows.push({
          route_id: routeId, mission_id: missionId, root_mission_id: rootMissionId,
          route_sequence: sequence, route_type: routeType, task_id: taskId,
          parent_task_id: parentTaskId, source_agent_id: sourceAgentId,
          source_role_id: sourceRoleId, source_role_binding_version: sourceVersion,
          target_agent_id: targetAgentId, target_role_id: targetRoleId,
          target_role_binding_version: targetVersion, finding_id: findingId,
          reviewed_agent_id: reviewedAgentId, idempotency_key: key,
          created_at: "2026-12-31 18:00:00"
        });
      }
    }
  };
}

const registryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [
    { agentId: sourceId, roleId: "qa_test_agent", status: "active",
      createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["qa-key"], scopes: ["mission:route"] },
    { agentId: targetId, roleId: "senior_engineering_agent", status: "active",
      createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["senior-key"], scopes: ["mission:route"] }
  ]
};
const missionReadback = {
  integrity: { verified: true, readOnly: true },
  mission: { missionId: "mission-route-001", rootMissionId: "root-route-001",
    status: "active", expiresAt: now + 60_000,
    authorizedAgentIds: [sourceId, targetId], allowedScopes: ["mission:route"] }
};
const uuidProvider = { randomUUID: () => "00000000-0000-4000-8000-000000000515" };

async function request(db = createDb()) {
  return {
    db, registryReadback, missionReadback, sourcePrincipal: await createPrincipal(),
    routeType: "qa_finding_to_senior", missionId: "mission-route-001",
    taskId: "task-route-001", targetAgentId: targetId,
    targetRoleId: "senior_engineering_agent", findingId: "finding-route-001",
    idempotencyKey: "mission-route-001:finding-route-001:qa-to-senior",
    now, cryptoProvider: uuidProvider
  };
}

test("persists an admitted route with stable identities and no execution side effects", async () => {
  const db = createDb();
  const result = await appendVcsAgentMissionRoute(await request(db));
  assert.equal(result.created, true);
  assert.equal(result.route.routeSequence, 1);
  assert.equal(result.route.sourceAgentId, sourceId);
  assert.equal(result.route.targetAgentId, targetId);
  assert.deepEqual(result.safety, {
    admitted: true, persisted: true, dispatched: false, assigned: false, executed: false
  });
  const readback = await listVcsAgentMissionRoutes({ db, missionId: "mission-route-001" });
  assert.equal(readback.routeCount, 1);
  assert.equal(readback.routes[0].routeId, result.route.routeId);
});

test("reuses an identical route idempotently and rejects conflicting reuse", async () => {
  const db = createDb();
  const input = await request(db);
  const first = await appendVcsAgentMissionRoute(input);
  const replay = await appendVcsAgentMissionRoute(input);
  assert.equal(replay.reused, true);
  assert.equal(replay.route.routeId, first.route.routeId);
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, taskId: "different-task"
  }), /Idempotency key conflict/);
});

test("rejects idempotent replay after the target role-binding version changes", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const changedRegistry = {
    ...registryReadback,
    records: registryReadback.records.map(record => record.agentId === targetId
      ? { ...record, roleBindingVersion: 2 } : record)
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, registryReadback: changedRegistry
  }), /Idempotency key conflict/);
});

test("rejects idempotent replay after the source role-binding version changes", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const changedRegistry = {
    ...registryReadback,
    records: registryReadback.records.map(record => record.agentId === sourceId
      ? { ...record, roleBindingVersion: 2 } : record)
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, registryReadback: changedRegistry
  }), /Idempotency key conflict/);
});

test("retries a stale route sequence after a concurrent append", async () => {
  const db = createDb({ simulateSequenceConflict: true });
  const result = await appendVcsAgentMissionRoute(await request(db));
  assert.equal(result.created, true);
  assert.equal(result.route.routeSequence, 2);
  const readback = await listVcsAgentMissionRoutes({ db, missionId: "mission-route-001" });
  assert.equal(readback.routeCount, 2);
  assert.equal(readback.routes[1].routeId, result.route.routeId);
});

test("reuses an identical route committed by a concurrent request", async () => {
  const db = createDb({ simulateIdempotencyConflict: true });
  const result = await appendVcsAgentMissionRoute(await request(db));
  assert.equal(result.created, false);
  assert.equal(result.reused, true);
  assert.equal(result.route.routeId, "00000000-0000-4000-8000-000000000998");
  const readback = await listVcsAgentMissionRoutes({ db, missionId: "mission-route-001" });
  assert.equal(readback.routeCount, 1);
});

test("fails closed when the mission or target is not authorized", async () => {
  const input = await request();
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, missionReadback: { ...missionReadback,
      integrity: { verified: false, readOnly: true } }
  }), /Verified read-only mission envelope is required/);
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, missionReadback: { ...missionReadback,
      mission: { ...missionReadback.mission, authorizedAgentIds: [sourceId] } }
  }), /Mission route target admission denied/);
});

test("fails closed for missing route scopes and forged principals", async () => {
  const input = await request();
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, sourcePrincipal: { ...input.sourcePrincipal }
  }), /verified_agent_principal_required/);
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, registryReadback: { ...registryReadback,
      records: registryReadback.records.map(record => record.agentId === targetId
        ? { ...record, scopes: [] } : record) }
  }), /Mission route target admission denied/);
});

test("rejects a concurrent idempotency winner with a different payload", async () => {
  const db = createDb({
    simulateIdempotencyConflict: true,
    simulateConflictingIdempotencyPayload: true
  });
  await assert.rejects(
    appendVcsAgentMissionRoute(await request(db)),
    /Idempotency key conflict/
  );
  const readback = await listVcsAgentMissionRoutes({ db, missionId: "mission-route-001" });
  assert.equal(readback.routeCount, 1);
  assert.equal(readback.routes[0].taskId, "concurrent-different-task");
});

test("rejects idempotent replay after the target agent is disabled", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const changedRegistry = {
    ...registryReadback,
    records: registryReadback.records.map(record => record.agentId === targetId
      ? { ...record, status: "disabled" } : record)
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, registryReadback: changedRegistry
  }), /Mission route target admission denied/);
});

test("rejects idempotent replay after the source agent is disabled", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const changedRegistry = {
    ...registryReadback,
    records: registryReadback.records.map(record => record.agentId === sourceId
      ? { ...record, status: "disabled" } : record)
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, registryReadback: changedRegistry
  }), /Mission route source admission denied/);
});


test("rejects idempotent replay after the mission envelope expires", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const expiredMission = {
    ...missionReadback,
    mission: { ...missionReadback.mission, expiresAt: now }
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, missionReadback: expiredMission
  }), /mission_envelope_invalid_or_expired/);
});

test("rejects idempotent replay after the mission route scope is revoked", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const revokedScopeMission = {
    ...missionReadback,
    mission: { ...missionReadback.mission, allowedScopes: [] }
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, missionReadback: revokedScopeMission
  }), /mission_scope_not_granted/);
});

test("rejects idempotent replay after the target is removed from the mission", async () => {
  const db = createDb();
  const input = await request(db);
  await appendVcsAgentMissionRoute(input);
  const targetRevokedMission = {
    ...missionReadback,
    mission: {
      ...missionReadback.mission,
      authorizedAgentIds: [sourceId]
    }
  };
  await assert.rejects(appendVcsAgentMissionRoute({
    ...input, missionReadback: targetRevokedMission
  }), /Mission route target admission denied/);
});
