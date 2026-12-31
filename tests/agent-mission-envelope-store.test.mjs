import test from "node:test";
import assert from "node:assert/strict";
import { validateVcsMissionEnvelope } from "../src/agents/agent-mission-envelope-contract.js";
import { readVcsAgentMissionEnvelopeSnapshot } from "../src/agents/agent-mission-envelope-store.js";

const now = Date.UTC(2026, 11, 31, 18, 0, 0);
const envelope = {
  mission_id: "mission-registry-001",
  root_mission_id: "root-registry-001",
  expires_at: now + 60_000,
  created_at: "2026-12-31T17:00:00.000Z",
  created_by: "central_intelligence"
};
const agentId = "vcs-agent-qa-01";
const event = (event_sequence, event_type, extra = {}) => ({
  event_id: "00000000-0000-4000-8000-" + String(event_sequence).padStart(12, "0"),
  mission_id: envelope.mission_id,
  event_sequence,
  event_type,
  agent_id: null,
  scope: null,
  actor: "central_intelligence",
  reason_code: "mission_registry_test",
  created_at: "2026-12-31T17:01:00.000Z",
  ...extra
});
const validEvents = [
  event(1, "mission_activated"),
  event(2, "agent_authorized", { agent_id: agentId }),
  event(3, "scope_granted", { scope: "mission:route" })
];

function fakeDb({ envelopes = [envelope], events = validEvents } = {}) {
  return {
    prepare(sql) {
      let missionFilter;
      return {
        bind(value) { missionFilter = value; return this; },
        async all() {
          if (sql.includes("FROM agent_mission_envelopes")) {
            return { results: missionFilter
              ? envelopes.filter(item => item.mission_id === missionFilter) : envelopes };
          }
          return { results: missionFilter
            ? events.filter(item => item.mission_id === missionFilter) : events };
        }
      };
    }
  };
}

test("projects an active mission from canonical database rows", async () => {
  const result = await readVcsAgentMissionEnvelopeSnapshot({ db: fakeDb(), now });
  assert.equal(result.integrity.verified, true);
  assert.equal(result.integrity.source, "d1_projection");
  assert.deepEqual(result.records[0].authorizedAgentIds, [agentId]);
  assert.deepEqual(result.records[0].allowedScopes, ["mission:route"]);
  assert.equal(result.records[0].status, "active");
  assert.equal(result.safety.callerMissionSnapshotsIgnored, true);
  assert.equal(result.safety.executionAuthorized, false);
});

test("projects revocation, completion, scope removal and expiry", () => {
  const revoked = validateVcsMissionEnvelope({
    envelope, now, events: [
      ...validEvents,
      event(4, "mission_revoked")
    ]
  });
  assert.equal(revoked.ok, true);
  assert.equal(revoked.mission.status, "revoked");
  const expired = validateVcsMissionEnvelope({
    envelope: { ...envelope, expires_at: now - 1 }, now, events: validEvents
  });
  assert.equal(expired.ok, true);
  assert.equal(expired.mission.status, "expired");
  const scopeRemoved = validateVcsMissionEnvelope({
    envelope, now, events: [
      ...validEvents,
      event(4, "scope_revoked", { scope: "mission:route" }),
      event(5, "scope_granted", { scope: "mission:inspect" })
    ]
  });
  assert.equal(scopeRemoved.ok, true);
  assert.deepEqual(scopeRemoved.mission.allowedScopes, ["mission:inspect"]);
});

test("fails closed on missing activation, gaps, duplicate grants and post-terminal events", () => {
  assert.equal(validateVcsMissionEnvelope({
    envelope, now, events: [event(1, "agent_authorized", { agent_id: agentId })]
  }).reason, "mission_envelope_activation_missing");
  assert.equal(validateVcsMissionEnvelope({
    envelope, now, events: [validEvents[0], event(3, "agent_authorized", { agent_id: agentId })]
  }).reason, "mission_envelope_event_history_invalid");
  assert.equal(validateVcsMissionEnvelope({
    envelope, now, events: [...validEvents,
      event(4, "agent_authorized", { agent_id: agentId })]
  }).reason, "mission_envelope_agent_authorization_invalid");
  assert.equal(validateVcsMissionEnvelope({
    envelope, now, events: [...validEvents, event(4, "mission_revoked"),
      event(5, "scope_granted", { scope: "mission:inspect" })]
  }).reason, "mission_envelope_event_after_terminal");
});

test("rejects empty authorization, invalid identities, and malformed timestamps", () => {
  assert.equal(validateVcsMissionEnvelope({
    envelope, now, events: [event(1, "mission_activated")]
  }).reason, "mission_envelope_authorization_empty");
  assert.equal(validateVcsMissionEnvelope({
    envelope, now, events: [
      event(1, "mission_activated"),
      event(2, "agent_authorized", { agent_id: "arbitrary-agent" }),
      validEvents[2]
    ]
  }).reason, "mission_envelope_agent_authorization_invalid");
  assert.equal(validateVcsMissionEnvelope({
    envelope: { ...envelope, created_at: "not-a-date" }, now, events: validEvents
  }).reason, "mission_envelope_record_invalid");
});

test("reads one mission from D1 and rejects orphaned or malformed event history", async () => {
  const one = await readVcsAgentMissionEnvelopeSnapshot({
    db: fakeDb(), missionId: envelope.mission_id, now
  });
  assert.equal(one.records.length, 1);
  await assert.rejects(readVcsAgentMissionEnvelopeSnapshot({ db: null, now }),
    /D1 database is required/);
  await assert.rejects(readVcsAgentMissionEnvelopeSnapshot({
    db: fakeDb({ events: [event(2, "scope_granted", { scope: "mission:route" })] }), now
  }), /activation_missing|event_history_invalid/);
  await assert.rejects(readVcsAgentMissionEnvelopeSnapshot({
    db: fakeDb({ events: [event(1, "mission_activated"),
      event(2, "agent_authorized", { agent_id: agentId }),
      event(3, "scope_granted", { scope: "mission:route" }),
      event(4, "scope_granted", { scope: "mission:route" })] }), now
  }), /scope_grant_invalid/);
});

