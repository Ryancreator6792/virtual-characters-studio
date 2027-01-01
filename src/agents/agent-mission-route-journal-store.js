import { evaluateVcsMissionRoute } from "./agent-mission-routing-contract.js";
import { evaluateVcsAgentMissionScopeAdmission } from "./agent-mission-scope-admission.js";
import { validateVcsAgentMissionRouteJournalSnapshot } from "./agent-mission-route-journal-contract.js";

function requiredText(value, field, maxLength = 128) {
  if (typeof value !== "string" || !value || value.trim() !== value ||
      value.length > maxLength || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(field + " is invalid.");
  }
  return value;
}

function normalizeRoute(row) {
  if (!row || typeof row.route_id !== "string" ||
      typeof row.mission_id !== "string" || typeof row.root_mission_id !== "string" ||
      !Number.isSafeInteger(row.route_sequence) || row.route_sequence < 1 ||
      typeof row.route_type !== "string" || typeof row.task_id !== "string" ||
      typeof row.source_agent_id !== "string" || typeof row.source_role_id !== "string" ||
      !Number.isSafeInteger(row.source_role_binding_version) ||
      typeof row.target_agent_id !== "string" || typeof row.target_role_id !== "string" ||
      !Number.isSafeInteger(row.target_role_binding_version) ||
      typeof row.idempotency_key !== "string" || typeof row.created_at !== "string") {
    throw new Error("Stored mission route record is invalid.");
  }
  return {
    routeId: row.route_id,
    missionId: row.mission_id,
    rootMissionId: row.root_mission_id,
    routeSequence: row.route_sequence,
    routeType: row.route_type,
    taskId: row.task_id,
    parentTaskId: row.parent_task_id ?? null,
    sourceAgentId: row.source_agent_id,
    sourceRoleId: row.source_role_id,
    sourceRoleBindingVersion: row.source_role_binding_version,
    targetAgentId: row.target_agent_id,
    targetRoleId: row.target_role_id,
    targetRoleBindingVersion: row.target_role_binding_version,
    findingId: row.finding_id ?? null,
    reviewedAgentId: row.reviewed_agent_id ?? null,
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at
  };
}

const COLUMNS = `route_id, mission_id, root_mission_id, route_sequence, route_type,
  task_id, parent_task_id, source_agent_id, source_role_id,
  source_role_binding_version, target_agent_id, target_role_id,
  target_role_binding_version, finding_id, reviewed_agent_id,
  idempotency_key, created_at`;

/**
 * Persists one identity-checked route in an append-only mission journal.
 * Both source and target must be authorized by the verified mission envelope
 * and carry mission:route in their registry and mission scopes.
 *
 * The supplied registry and mission readbacks are validated projections,
 * not cryptographic signatures over D1. This store records admission only:
 * it never assigns tasks, dispatches queues, invokes tools, or executes agents.
 */
export async function appendVcsAgentMissionRoute({
  db,
  registryReadback,
  missionReadback,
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
  const key = requiredText(idempotencyKey, "idempotencyKey", 256);
  if (!cryptoProvider || typeof cryptoProvider.randomUUID !== "function") {
    throw new Error("A secure UUID provider is required.");
  }
  if (!missionReadback || missionReadback.integrity?.verified !== true ||
      missionReadback.integrity?.readOnly !== true ||
      !missionReadback.mission || missionReadback.mission.missionId !== missionId) {
    throw new Error("Verified read-only mission envelope is required.");
  }
  const sourceAdmission = evaluateVcsAgentMissionScopeAdmission({
    registryReadback, verifiedPrincipal: sourcePrincipal,
    missionReadback, requiredScope: "mission:route", now
  });
  if (!sourceAdmission.admitted) {
    throw new Error("Mission route source admission denied: " + sourceAdmission.reason);
  }
  const targetRecord = registryReadback.records.find(record =>
    record?.agentId === targetAgentId
  );
  if (!targetRecord || targetRecord.status !== "active" ||
      !missionReadback.mission.authorizedAgentIds?.includes(targetAgentId) ||
      !missionReadback.mission.allowedScopes?.includes("mission:route") ||
      !targetRecord.scopes?.includes("mission:route")) {
    throw new Error("Mission route target admission denied.");
  }
  const routeAdmission = evaluateVcsMissionRoute({
    routeType, missionId, taskId, parentTaskId, sourcePrincipal,
    identityRegistryReadback: registryReadback, targetAgentId, targetRoleId,
    findingId, reviewedAgentId
  });
  if (!routeAdmission.allowed) {
    throw new Error("Mission route admission denied: " + routeAdmission.reason);
  }

  const mission = missionReadback.mission;
  const rootMissionId = mission.rootMissionId === undefined
    ? missionId : requiredText(mission.rootMissionId, "rootMissionId");
  const existing = await db.prepare(`
    SELECT ${COLUMNS} FROM agent_mission_route_journal
    WHERE mission_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(missionId, key).first();
  if (existing) {
    const route = normalizeRoute(existing);
    if (route.rootMissionId !== rootMissionId || route.routeType !== routeType ||
        route.taskId !== taskId || route.parentTaskId !== parentTaskId ||
        route.sourceAgentId !== sourceAdmission.agentId ||
        route.sourceRoleId !== sourceAdmission.roleId ||
        route.sourceRoleBindingVersion !== sourceAdmission.roleBindingVersion ||
        route.targetAgentId !== targetAgentId || route.targetRoleId !== targetRoleId ||
        route.targetRoleBindingVersion !== targetRecord.roleBindingVersion ||
        route.findingId !== findingId || route.reviewedAgentId !== reviewedAgentId) {
      throw new Error("Idempotency key conflict: mission route does not match.");
    }
    return {
      created: false, reused: true, route,
      safety: { admitted: true, persisted: true, dispatched: false, assigned: false, executed: false }
    };
  }

  // SQLite serializes writes, but two callers can both read the same MAX(sequence)
  // before either INSERT commits. The database trigger rejects the stale sequence;
  // retry only that specific conflict, with a fresh read, and keep the retry bounded.
  let routeId;
  let expectedSequence;
  let persisted = false;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const sequenceRow = await db.prepare(`
      SELECT COALESCE(MAX(route_sequence), 0) AS last_sequence
      FROM agent_mission_route_journal WHERE mission_id = ?
    `).bind(missionId).first();
    const lastSequence = sequenceRow?.last_sequence ?? 0;
    if (!Number.isSafeInteger(lastSequence) || lastSequence < 0) {
      throw new Error("Mission route journal sequence readback is invalid.");
    }
    routeId = cryptoProvider.randomUUID();
    if (typeof routeId !== "string" || !/^[0-9a-f-]{36}$/i.test(routeId)) {
      throw new Error("Secure route identity generation failed.");
    }
    expectedSequence = lastSequence + 1;
    const statement = db.prepare(`
      INSERT INTO agent_mission_route_journal (
        route_id, mission_id, root_mission_id, route_sequence, route_type,
        task_id, parent_task_id, source_agent_id, source_role_id,
        source_role_binding_version, target_agent_id, target_role_id,
        target_role_binding_version, finding_id, reviewed_agent_id, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      routeId, missionId, rootMissionId, expectedSequence, routeType,
      taskId, parentTaskId, sourceAdmission.agentId, sourceAdmission.roleId,
      sourceAdmission.roleBindingVersion, targetAgentId, targetRoleId,
      targetRecord.roleBindingVersion, findingId, reviewedAgentId, key
    );
    try {
      await db.batch([statement]);
      persisted = true;
      break;
    } catch (error) {
      // A concurrent request may have committed the same idempotency key after
      // our initial read. Resolve that race by reading the winner and comparing
      // every admitted field; never treat a different payload as a replay.
      const raced = await db.prepare(`
        SELECT ${COLUMNS} FROM agent_mission_route_journal
        WHERE mission_id = ? AND idempotency_key = ? LIMIT 1
      `).bind(missionId, key).first();
      if (raced) {
        const route = normalizeRoute(raced);
        if (route.rootMissionId !== rootMissionId || route.routeType !== routeType ||
            route.taskId !== taskId || route.parentTaskId !== parentTaskId ||
            route.sourceAgentId !== sourceAdmission.agentId ||
            route.sourceRoleId !== sourceAdmission.roleId ||
            route.sourceRoleBindingVersion !== sourceAdmission.roleBindingVersion ||
            route.targetAgentId !== targetAgentId || route.targetRoleId !== targetRoleId ||
            route.targetRoleBindingVersion !== targetRecord.roleBindingVersion ||
            route.findingId !== findingId || route.reviewedAgentId !== reviewedAgentId) {
          throw new Error("Idempotency key conflict: mission route does not match.");
        }
        return {
          created: false, reused: true, route,
          safety: { admitted: true, persisted: true, dispatched: false, assigned: false, executed: false }
        };
      }
      const message = String(error?.message ?? error);
      if (!message.includes("mission route sequence is not contiguous") || attempt === 2) {
        throw error;
      }
    }
  }
  if (!persisted) throw new Error("Mission route persistence retry limit exceeded.");
  const sourceRecord = registryReadback.records.find(record =>
    record.agentId === sourceAdmission.agentId
  );

  const stored = await db.prepare(`
    SELECT ${COLUMNS} FROM agent_mission_route_journal
    WHERE mission_id = ? AND idempotency_key = ? LIMIT 1
  `).bind(missionId, key).first();
  if (!stored) throw new Error("Mission route persistence was not accepted.");
  const route = normalizeRoute(stored);
  if (route.routeId !== routeId || route.sourceAgentId !== sourceRecord.agentId ||
      route.targetAgentId !== targetAgentId || route.routeSequence !== expectedSequence) {
    throw new Error("Persisted mission route does not match the admitted request.");
  }
  return {
    created: true, reused: false, route,
    safety: { admitted: true, persisted: true, dispatched: false, assigned: false, executed: false }
  };
}

/** Reads mission routes in sequence order without changing journal state. */
export async function listVcsAgentMissionRoutes({ db, missionId } = {}) {
  if (!db || typeof db.prepare !== "function") throw new Error("A D1 database is required.");
  const id = requiredText(missionId, "missionId");
  const result = await db.prepare(`
    SELECT ${COLUMNS} FROM agent_mission_route_journal
    WHERE mission_id = ? ORDER BY route_sequence ASC
  `).bind(id).all();
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Mission route journal could not be read.");
  }
  const routes = result.results.map(normalizeRoute);
  return validateVcsAgentMissionRouteJournalSnapshot({ missionId: id, routes });
}
