const ROUTE_TYPES = new Set([
  "qa_finding_to_senior",
  "senior_to_specialist_fixer",
  "specialist_fixer_result_to_senior",
  "senior_to_qa_reverification",
  "senior_final_result_to_central"
]);

const FIXER_ROLES = new Set([
  "specialist_fixer_agent",
  "repository_engineering_agent",
  "infrastructure_operations_agent",
  "security_analysis_agent",
  "debugging_agent",
  "database_integrity_agent"
]);

function validText(value, maxLength = 128) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= maxLength && value.trim() === value &&
    !/[\\u0000-\\u001f\\u007f]/.test(value);
}

function invalid(reason) {
  throw new Error("Mission route journal readback is invalid: " + reason);
}

function sameContext(left, right) {
  return left.missionId === right.missionId &&
    left.rootMissionId === right.rootMissionId &&
    left.taskId === right.taskId &&
    left.parentTaskId === right.parentTaskId;
}

function findPrior(routes, beforeSequence, predicate) {
  return routes.find(route => route.routeSequence < beforeSequence && predicate(route));
}

/**
 * Independently validates the complete append-only route history after it is
 * read from storage. This is structural and lineage verification, not a
 * cryptographic signature over the database or proof of agent execution.
 */
export function validateVcsAgentMissionRouteJournalSnapshot({
  missionId, routes
} = {}) {
  if (!validText(missionId) || !Array.isArray(routes)) {
    invalid("mission identity or route collection is missing");
  }

  const routeIds = new Set();
  const idempotencyKeys = new Set();
  let rootMissionId = null;

  for (let index = 0; index < routes.length; index += 1) {
    const route = routes[index];
    if (!route || route.missionId !== missionId ||
        route.routeSequence !== index + 1 ||
        !validText(route.routeId, 64) ||
        !validText(route.rootMissionId) ||
        !ROUTE_TYPES.has(route.routeType) ||
        !validText(route.taskId) ||
        !(route.parentTaskId === null || validText(route.parentTaskId)) ||
        !validText(route.sourceAgentId) || !validText(route.sourceRoleId, 96) ||
        !Number.isSafeInteger(route.sourceRoleBindingVersion) ||
        route.sourceRoleBindingVersion < 1 ||
        !validText(route.targetAgentId) || !validText(route.targetRoleId, 96) ||
        !Number.isSafeInteger(route.targetRoleBindingVersion) ||
        route.targetRoleBindingVersion < 1 ||
        !(route.findingId === null || validText(route.findingId)) ||
        !(route.reviewedAgentId === null || validText(route.reviewedAgentId, 96)) ||
        !validText(route.idempotencyKey, 256) ||
        !validText(route.createdAt, 64) ||
        route.sourceAgentId === route.targetAgentId) {
      invalid("route record or contiguous sequence is malformed");
    }
    if (rootMissionId === null) rootMissionId = route.rootMissionId;
    if (route.rootMissionId !== rootMissionId) invalid("root mission identity changed");
    if (routeIds.has(route.routeId) || idempotencyKeys.has(route.idempotencyKey)) {
      invalid("duplicate route identity or idempotency key");
    }
    routeIds.add(route.routeId);
    idempotencyKeys.add(route.idempotencyKey);

    if (route.routeType === "qa_finding_to_senior") {
      if (route.sourceRoleId !== "qa_test_agent" ||
          route.targetRoleId !== "senior_engineering_agent" ||
          route.parentTaskId !== null || !validText(route.findingId) ||
          route.reviewedAgentId !== null) {
        invalid("QA finding route shape is invalid");
      }
      continue;
    }

    if (route.routeType === "senior_to_specialist_fixer") {
      const predecessor = findPrior(routes, route.routeSequence, prior =>
        prior.routeType === "qa_finding_to_senior" &&
        prior.missionId === route.missionId &&
        prior.rootMissionId === route.rootMissionId &&
        prior.findingId === route.findingId &&
        prior.taskId === route.parentTaskId &&
        prior.targetAgentId === route.sourceAgentId
      );
      if (route.sourceRoleId !== "senior_engineering_agent" ||
          !FIXER_ROLES.has(route.targetRoleId) ||
          !validText(route.parentTaskId) || !validText(route.findingId) ||
          route.reviewedAgentId !== null || !predecessor) {
        invalid("fixer dispatch lacks its matching QA finding predecessor");
      }
      continue;
    }

    if (route.routeType === "specialist_fixer_result_to_senior") {
      const predecessor = findPrior(routes, route.routeSequence, prior =>
        prior.routeType === "senior_to_specialist_fixer" &&
        sameContext(prior, route) &&
        prior.findingId === route.findingId &&
        prior.sourceAgentId === route.targetAgentId &&
        prior.sourceRoleId === route.targetRoleId &&
        prior.targetAgentId === route.sourceAgentId &&
        prior.targetRoleId === route.sourceRoleId
      );
      if (!FIXER_ROLES.has(route.sourceRoleId) ||
          route.targetRoleId !== "senior_engineering_agent" ||
          !validText(route.parentTaskId) || !validText(route.findingId) ||
          route.reviewedAgentId !== null || !predecessor) {
        invalid("fixer result does not match its exact dispatch lineage");
      }
      continue;
    }

    if (route.routeType === "senior_to_qa_reverification") {
      const chain = findPrior(routes, route.routeSequence, prior => {
        if (prior.routeType !== "specialist_fixer_result_to_senior" ||
            !sameContext(prior, route) || prior.findingId !== route.findingId ||
            prior.targetAgentId !== route.sourceAgentId) return false;
        const dispatch = findPrior(routes, prior.routeSequence, candidate =>
          candidate.routeType === "senior_to_specialist_fixer" &&
          sameContext(candidate, prior) &&
          candidate.findingId === route.findingId &&
          candidate.sourceAgentId === prior.targetAgentId &&
          candidate.sourceRoleId === prior.targetRoleId &&
          candidate.targetAgentId === prior.sourceAgentId
        );
        if (!dispatch) return false;
        const finding = findPrior(routes, dispatch.routeSequence, candidate =>
          candidate.routeType === "qa_finding_to_senior" &&
          candidate.missionId === route.missionId &&
          candidate.rootMissionId === route.rootMissionId &&
          candidate.findingId === route.findingId &&
          candidate.taskId === dispatch.parentTaskId &&
          candidate.targetAgentId === dispatch.sourceAgentId
        );
        return Boolean(finding &&
          route.reviewedAgentId !== finding.sourceAgentId &&
          route.reviewedAgentId !== dispatch.sourceAgentId &&
          route.reviewedAgentId !== dispatch.targetAgentId &&
          route.reviewedAgentId !== route.sourceAgentId &&
          route.reviewedAgentId !== route.targetAgentId);
      });
      if (route.sourceRoleId !== "senior_engineering_agent" ||
          route.targetRoleId !== "qa_test_agent" ||
          !validText(route.parentTaskId) || !validText(route.findingId) ||
          !validText(route.reviewedAgentId, 96) || !chain) {
        invalid("QA re-verification lacks exact finding lineage or reviewer independence");
      }
      continue;
    }

    if (route.routeType === "senior_final_result_to_central") {
      const predecessor = findPrior(routes, route.routeSequence, prior =>
        prior.routeType === "senior_to_qa_reverification" &&
        sameContext(prior, route) &&
        prior.findingId === route.findingId &&
        prior.sourceAgentId === route.sourceAgentId
      );
      if (route.sourceRoleId !== "senior_engineering_agent" ||
          route.targetRoleId !== "central_intelligence" ||
          !validText(route.parentTaskId) || !validText(route.findingId) ||
          route.reviewedAgentId !== null || !predecessor) {
        invalid("final report lacks matching independent QA re-verification");
      }
    }
  }

  return Object.freeze({
    missionId,
    routeCount: routes.length,
    routes: Object.freeze(routes.slice()),
    integrity: Object.freeze({ verified: true, readOnly: true, lineageVerified: true }),
    safety: Object.freeze({
      mutated: false, dispatched: false, assigned: false, executed: false
    })
  });
}
