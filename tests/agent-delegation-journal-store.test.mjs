import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyVcsAgentPrincipalAssertion } from "../src/agents/agent-principal-assertion.js";
import {
  createVcsAgentDelegationHandoff,
  listVcsAgentDelegationHandoffs
} from "../src/agents/agent-delegation-journal-store.js";

const encoder = new TextEncoder();
const cryptoProvider = webcrypto;
const now = Date.UTC(2026, 11, 31, 15, 0, 0);
const issuer = "https://identity.vcs.internal";
const audience = "vcs-agent-runtime";
const delegatorId = "vcs-agent-senior-engineering-01";
const targetId = "vcs-agent-specialist-fixer-01";

function base64Url(bytes) {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join("");
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}
function jsonSegment(value) { return base64Url(encoder.encode(JSON.stringify(value))); }
async function principal() {
  const pair = await cryptoProvider.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"]
  );
  const spki = new Uint8Array(await cryptoProvider.subtle.exportKey("spki", pair.publicKey));
  const binary = Array.from(spki, byte => String.fromCharCode(byte)).join("");
  const pem = ["-----BEGIN PUBLIC KEY-----",
    ...btoa(binary).match(/.{1,64}/g), "-----END PUBLIC KEY-----"].join(String.fromCharCode(10));
  const issuedAt = Math.floor(now / 1000);
  const input = jsonSegment({ alg: "RS256", typ: "JWT" }) + "." + jsonSegment({
    iss: issuer, aud: audience, sub: delegatorId,
    role: "senior_engineering_agent", jti: "delegation-journal-test-01",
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

function createDb() {
  const rows = [];
  return {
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
        _values: () => values
      };
    },
    async batch(statements) {
      for (const statement of statements) {
        const [handoffId, missionId, rootMissionId, parentTaskId,
          delegatorAgentId, delegatorRoleId, roleVersion, targetAgentId,
          targetRoleId, targetRoleVersion, delegatorScope, targetScope, key, reason] = statement._values();
        if (rows.some(row => row.mission_id === missionId && row.idempotency_key === key)) continue;
        rows.push({
          handoff_id: handoffId, mission_id: missionId, root_mission_id: rootMissionId,
          parent_task_id: parentTaskId, delegator_agent_id: delegatorAgentId,
          delegator_role_id: delegatorRoleId, delegator_role_binding_version: roleVersion,
          target_agent_id: targetAgentId, target_role_id: targetRoleId,
          target_role_binding_version: targetRoleVersion,
          delegator_scope: delegatorScope, target_scope: targetScope,
          idempotency_key: key, reason_code: reason, state: "admitted",
          created_at: "2026-12-31 00:00:00"
        });
      }
    }
  };
}

const registryReadback = {
  integrity: { verified: true, readOnly: true },
  records: [
    { agentId: delegatorId, roleId: "senior_engineering_agent", status: "active",
      createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["key-senior-01"], scopes: ["mission:delegate"] },
    { agentId: targetId, roleId: "specialist_fixer_agent", status: "active",
      createdAt: "2026-12-30T00:00:00Z", roleBindingVersion: 1,
      credentialKeyIds: ["key-fixer-01"], scopes: ["mission:accept_delegation"] }
  ]
};
const missionReadback = {
  integrity: { verified: true, readOnly: true },
  mission: { missionId: "mission-001", rootMissionId: "root-001", status: "active",
    expiresAt: now + 60_000, authorizedAgentIds: [delegatorId, targetId],
    allowedScopes: ["mission:delegate", "mission:accept_delegation"] }
};
const uuidProvider = { randomUUID: () => "00000000-0000-4000-8000-000000000009" };

async function input(db = createDb()) {
  return { db, registryReadback, verifiedDelegatorPrincipal: await principal(),
    missionReadback, targetAgentId: targetId, parentTaskId: "diagnose-root-cause",
    idempotencyKey: "mission-001:fixer:diagnose-root-cause",
    now, cryptoProvider: uuidProvider };
}

test("persists an admitted delegation handoff without dispatch or execution", async () => {
  const db = createDb();
  const result = await createVcsAgentDelegationHandoff(await input(db));
  assert.equal(result.created, true);
  assert.equal(result.handoff.missionId, "mission-001");
  assert.equal(result.handoff.rootMissionId, "root-001");
  assert.equal(result.handoff.delegatorAgentId, delegatorId);
  assert.equal(result.handoff.targetAgentId, targetId);
  assert.equal(result.handoff.targetRoleBindingVersion, 1);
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
  const request = await input(db);
  const first = await createVcsAgentDelegationHandoff(request);
  const replay = await createVcsAgentDelegationHandoff(request);
  assert.equal(first.created, true);
  assert.equal(replay.reused, true);
  assert.equal(replay.handoff.handoffId, first.handoff.handoffId);
});

test("rejects conflicting idempotency reuse", async () => {
  const db = createDb();
  const request = await input(db);
  await createVcsAgentDelegationHandoff(request);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, reasonCode: "different_reason"
  }), /Idempotency key conflict/);
});

test("fails closed for unverified principal, mission, registry, and unauthorized target", async () => {
  const request = await input();
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, verifiedDelegatorPrincipal: { ...request.verifiedDelegatorPrincipal }
  }), /verified_delegator_principal_required/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, missionReadback: { ...missionReadback, integrity: { verified: false, readOnly: true } }
  }), /verified_read_only_mission_envelope_required/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, registryReadback: { ...registryReadback, integrity: { verified: false, readOnly: true } }
  }), /verified_read_only_identity_registry_required/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, targetAgentId: "vcs-agent-unknown-01"
  }), /target_not_authorized_for_mission/);
});

test("rejects expired missions and self-delegation", async () => {
  const request = await input();
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, now: now + 60_000
  }), /mission_envelope_invalid_or_expired/);
  await assert.rejects(createVcsAgentDelegationHandoff({
    ...request, targetAgentId: delegatorId
  }), /self_delegation_prohibited/);
});
