import { validateVcsMissionEnvelope } from "./agent-mission-envelope-contract.js";

function requiredDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
}
function rows(result, label) {
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Stored " + label + " readback is invalid.");
  }
  return result.results;
}

/**
 * Reads canonical mission envelopes and their append-only authorization events
 * directly from D1. Caller-supplied mission snapshots are never accepted.
 *
 * This is a validated read-only database projection, not cryptographic proof
 * of database integrity. It does not create missions or authorize execution.
 */
export async function readVcsAgentMissionEnvelopeSnapshot({ db, missionId, now = Date.now() } = {}) {
  requiredDatabase(db);
  if (missionId !== undefined &&
      (typeof missionId !== "string" || !missionId || missionId.trim() !== missionId ||
       missionId.length > 128 || /[\\u0000-\\u001f\\u007f]/.test(missionId))) {
    throw new Error("Mission ID is invalid.");
  }
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new Error("Mission snapshot time is invalid.");
  }
  const envelopeResult = missionId === undefined
    ? await db.prepare(`SELECT mission_id, root_mission_id, expires_at, created_at, created_by
        FROM agent_mission_envelopes ORDER BY mission_id ASC`).all()
    : await db.prepare(`SELECT mission_id, root_mission_id, expires_at, created_at, created_by
        FROM agent_mission_envelopes WHERE mission_id = ?`).bind(missionId).all();
  const envelopes = rows(envelopeResult, "mission envelope");
  const eventResult = missionId === undefined
    ? await db.prepare(`SELECT event_id, mission_id, event_sequence, event_type, agent_id,
        scope, actor, reason_code, created_at
        FROM agent_mission_envelope_events ORDER BY mission_id ASC, event_sequence ASC`).all()
    : await db.prepare(`SELECT event_id, mission_id, event_sequence, event_type, agent_id,
        scope, actor, reason_code, created_at
        FROM agent_mission_envelope_events WHERE mission_id = ?
        ORDER BY event_sequence ASC`).bind(missionId).all();
  const events = rows(eventResult, "mission envelope event");
  const eventsByMission = new Map();
  for (const event of events) {
    const list = eventsByMission.get(event.mission_id) ?? [];
    list.push(event);
    eventsByMission.set(event.mission_id, list);
  }
  const knownMissionIds = new Set(envelopes.map(item => item.mission_id));
  if (events.some(event => !knownMissionIds.has(event.mission_id))) {
    throw new Error("Mission event references an unknown mission.");
  }
  const records = envelopes.map(envelope => {
    const result = validateVcsMissionEnvelope({
      envelope, events: eventsByMission.get(envelope.mission_id) ?? [], now
    });
    if (!result.ok) {
      throw new Error("Stored mission envelope is invalid: " + result.reason);
    }
    return result.mission;
  });
  return Object.freeze({
    records: Object.freeze(records),
    integrity: Object.freeze({ verified: true, readOnly: true, source: "d1_projection" }),
    safety: Object.freeze({
      databaseAuthoritativeReadback: true,
      callerMissionSnapshotsIgnored: true,
      mutated: false,
      missionsCreated: false,
      taskAssigned: false,
      dispatched: false,
      executionAuthorized: false
    })
  });
}
