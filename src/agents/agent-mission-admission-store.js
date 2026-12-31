import { readVcsAgentIdentityRegistrySnapshot } from "./agent-identity-registry-store.js";
import { readVcsAgentMissionEnvelopeSnapshot } from "./agent-mission-envelope-store.js";
import { evaluateVcsAgentMissionScopeAdmission } from "./agent-mission-scope-admission.js";
import { evaluateVcsAgentDelegationAdmission } from "./agent-delegation-admission.js";

function requiredMissionId(value) {
  if (typeof value !== "string" || !value || value.trim() !== value ||
      value.length > 128 || /[\\u0000-\\u001f\\u007f]/.test(value)) {
    throw new Error("Mission ID is invalid.");
  }
  return value;
}

async function readAdmissionEvidence({ db, missionId, now }) {
  const id = requiredMissionId(missionId);
  const [registryReadback, missionSnapshot] = await Promise.all([
    readVcsAgentIdentityRegistrySnapshot({ db }),
    readVcsAgentMissionEnvelopeSnapshot({ db, missionId: id, now })
  ]);
  const mission = missionSnapshot.records.find(record => record.missionId === id);
  if (!mission) return { missing: true };
  return {
    registryReadback,
    missionReadback: Object.freeze({
      mission,
      integrity: missionSnapshot.integrity,
      safety: missionSnapshot.safety
    })
  };
}

/**
 * Evaluates mission scope using identity and mission records read directly
 * from D1. Caller-supplied snapshots are intentionally not accepted.
 * Database projections are structurally validated, not cryptographically
 * signed; the agent principal itself must still be cryptographically verified.
 */
export async function evaluateVcsAgentMissionScopeAdmissionFromD1({
  db, missionId, verifiedPrincipal, requiredScope, now = Date.now()
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const evidence = await readAdmissionEvidence({ db, missionId, now });
  if (evidence.missing) {
    return Object.freeze({ admitted: false, reason: "mission_envelope_not_found" });
  }
  const result = evaluateVcsAgentMissionScopeAdmission({
    registryReadback: evidence.registryReadback,
    missionReadback: evidence.missionReadback,
    verifiedPrincipal,
    requiredScope,
    now
  });
  return Object.freeze({
    ...result,
    evidence: Object.freeze({
      identityRegistryReadFromD1: true,
      missionEnvelopeReadFromD1: true,
      databaseProjectionCryptographicallySigned: false
    })
  });
}

/**
 * Evaluates delegation using identity and mission records read directly from
 * D1. Caller-supplied snapshots are intentionally not accepted.
 */
export async function evaluateVcsAgentDelegationAdmissionFromD1({
  db, missionId, verifiedDelegatorPrincipal, targetAgentId,
  delegatorScope = "mission:delegate",
  targetScope = "mission:accept_delegation",
  now = Date.now()
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
  const evidence = await readAdmissionEvidence({ db, missionId, now });
  if (evidence.missing) {
    return Object.freeze({ admitted: false, reason: "mission_envelope_not_found" });
  }
  const result = evaluateVcsAgentDelegationAdmission({
    registryReadback: evidence.registryReadback,
    missionReadback: evidence.missionReadback,
    verifiedDelegatorPrincipal,
    targetAgentId,
    delegatorScope,
    targetScope,
    now
  });
  return Object.freeze({
    ...result,
    evidence: Object.freeze({
      identityRegistryReadFromD1: true,
      missionEnvelopeReadFromD1: true,
      databaseProjectionCryptographicallySigned: false
    })
  });
}
