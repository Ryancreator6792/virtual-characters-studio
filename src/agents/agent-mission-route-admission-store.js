import { readVcsAgentIdentityRegistrySnapshot } from "./agent-identity-registry-store.js";
import { readVcsAgentMissionEnvelopeSnapshot } from "./agent-mission-envelope-store.js";
import { appendVcsAgentMissionRoute } from "./agent-mission-route-journal-store.js";

function requiredMissionId(value) {
  if (typeof value !== "string" || !value || value.trim() !== value ||
      value.length > 128 || /[\\u0000-\\u001f\\u007f]/.test(value)) {
    throw new Error("Mission ID is invalid.");
  }
  return value;
}

/**
 * Reads identity and mission authorization directly from D1 before appending
 * a route. Caller-supplied registry or mission snapshots are not accepted.
 *
 * The existing append operation revalidates the resulting projections before
 * persistence. D1 projection validation is structural, not a cryptographic
 * signature, and this wrapper does not claim serializable authorization across
 * concurrent lifecycle changes. A later schema-bound writer must enforce
 * current authorization at the SQL persistence boundary.
 */
export async function appendVcsAgentMissionRouteFromD1({
  db,
  sourcePrincipal,
  routeType,
  missionId,
  taskId,
  parentTaskId = null,
  targetAgentId,
  targetRoleId,
  findingId = null,
  reviewedAgentId = null,
  idempotencyKey,
  now = Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new Error("A D1 database with atomic batch support is required.");
  }
  const id = requiredMissionId(missionId);
  const [registryReadback, missionSnapshot] = await Promise.all([
    readVcsAgentIdentityRegistrySnapshot({ db }),
    readVcsAgentMissionEnvelopeSnapshot({ db, missionId: id, now })
  ]);
  const mission = missionSnapshot.records.find(record => record.missionId === id);
  if (!mission) {
    throw new Error("Mission route admission denied: mission_envelope_not_found.");
  }
  const missionReadback = Object.freeze({
    mission,
    integrity: missionSnapshot.integrity,
    safety: missionSnapshot.safety
  });
  const result = await appendVcsAgentMissionRoute({
    db,
    registryReadback,
    missionReadback,
    sourcePrincipal,
    routeType,
    missionId: id,
    taskId,
    parentTaskId,
    targetAgentId,
    targetRoleId,
    findingId,
    reviewedAgentId,
    idempotencyKey,
    now,
    cryptoProvider
  });
  return Object.freeze({
    ...result,
    evidence: Object.freeze({
      identityRegistryReadFromD1: true,
      missionEnvelopeReadFromD1: true,
      databaseProjectionCryptographicallySigned: false,
      concurrentAuthorizationChangesSerialized: false
    })
  });
}
