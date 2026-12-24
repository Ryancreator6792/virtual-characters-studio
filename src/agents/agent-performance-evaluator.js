
const DEFAULT_MINIMUM_RESOLVED_TASKS = 5;

function safeCount(value) {
  const number = Number(value ?? 0);

  if (!Number.isSafeInteger(number) || number < 0) {
    return 0;
  }

  return number;
}

function safeAgentId(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(0, 128);
}

function calculatePercentage(numerator, denominator) {
  if (denominator <= 0) {
    return null;
  }

  return Math.round((numerator / denominator) * 10000) / 100;
}

function evaluateAgent(agent, minimumResolvedTasks) {
  const totalTasks = safeCount(agent.totalTasks);
  const completedTasks = safeCount(agent.completedTasks);
  const failedTasks = safeCount(agent.failedTasks);
  const retriedTasks = safeCount(agent.retriedTasks);
  const staleTasks = safeCount(agent.staleTasks);

  const resolvedTasks = completedTasks + failedTasks;

  const successRate = calculatePercentage(
    completedTasks,
    resolvedTasks
  );

  const failureRate = calculatePercentage(
    failedTasks,
    resolvedTasks
  );

  const retryRate = calculatePercentage(
    retriedTasks,
    totalTasks
  );

  const staleRate = calculatePercentage(
    staleTasks,
    totalTasks
  );

  const reviewReasons = [];

  if (resolvedTasks < minimumResolvedTasks) {
    return {
      agentId: safeAgentId(agent.agentId),
      rank: null,
      score: null,
      status: "insufficient_data",
      totalTasks,
      resolvedTasks,
      completedTasks,
      failedTasks,
      retriedTasks,
      staleTasks,
      successRate,
      failureRate,
      retryRate,
      staleRate,
      reviewReasons: [
        `At least ${minimumResolvedTasks} resolved tasks are required.`
      ]
    };
  }

  const score = Math.round(
    (
      successRate * 0.8 +
      (100 - retryRate) * 0.1 +
      (100 - staleRate) * 0.1
    ) * 100
  ) / 100;

  if (failureRate >= 30) {
    reviewReasons.push("Failure rate is 30% or higher.");
  }

  if (retryRate >= 25) {
    reviewReasons.push("Retry rate is 25% or higher.");
  }

  if (staleRate >= 20) {
    reviewReasons.push("Stale task rate is 20% or higher.");
  }

  let status;

  if (reviewReasons.length > 0 || score < 75) {
    status = "needs_review";
  } else if (score >= 90) {
    status = "top_performer";
  } else {
    status = "solid";
  }

  return {
    agentId: safeAgentId(agent.agentId),
    rank: null,
    score,
    status,
    totalTasks,
    resolvedTasks,
    completedTasks,
    failedTasks,
    retriedTasks,
    staleTasks,
    successRate,
    failureRate,
    retryRate,
    staleRate,
    reviewReasons
  };
}

export function evaluateAgentPerformance(
  performanceSummary,
  {
    minimumResolvedTasks = DEFAULT_MINIMUM_RESOLVED_TASKS
  } = {}
) {
  if (
    !performanceSummary ||
    !Array.isArray(performanceSummary.agents)
  ) {
    throw new Error("Invalid agent performance summary.");
  }

  if (
    !Number.isSafeInteger(minimumResolvedTasks) ||
    minimumResolvedTasks < 1
  ) {
    throw new Error("Invalid minimum resolved task threshold.");
  }

  const seenIds = new Set();

  const evaluations = performanceSummary.agents
    .map(agent => {
      const normalized = evaluateAgent(
        agent || {},
        minimumResolvedTasks
      );

      if (!normalized.agentId) {
        return null;
      }

      if (seenIds.has(normalized.agentId)) {
        return null;
      }

      seenIds.add(normalized.agentId);

      return normalized;
    })
    .filter(Boolean);

  evaluations.sort((a, b) => {
    const aEvaluated = a.score !== null;
    const bEvaluated = b.score !== null;

    if (aEvaluated !== bEvaluated) {
      return aEvaluated ? -1 : 1;
    }

    if (aEvaluated && bEvaluated && a.score !== b.score) {
      return b.score - a.score;
    }

    if (a.resolvedTasks !== b.resolvedTasks) {
      return b.resolvedTasks - a.resolvedTasks;
    }

    if (a.totalTasks !== b.totalTasks) {
      return b.totalTasks - a.totalTasks;
    }

    return a.agentId.localeCompare(b.agentId);
  });

  let rank = 0;

  for (const evaluation of evaluations) {
    if (evaluation.score !== null) {
      rank += 1;
      evaluation.rank = rank;
    }
  }

  const evaluatedAgents = evaluations.filter(
    agent => agent.score !== null
  );
  const returnedAgentCount = Math.max(
    evaluations.length,
    safeCount(performanceSummary.returnedAgentCount) ||
      performanceSummary.agents.length
  );
  const sourceAgentCount = Math.max(
    returnedAgentCount,
    safeCount(performanceSummary.agentCount)
  );

  return {
    generatedAt: new Date().toISOString(),

    policy: {
      minimumResolvedTasks,
      weights: {
        successRate: 80,
        retryRate: 10,
        staleRate: 10
      },
      thresholds: {
        topPerformer: 90,
        solid: 75,
        maximumFailureRate: 30,
        maximumRetryRate: 25,
        maximumStaleRate: 20
      }
    },

    summary: {
      totalAgents: sourceAgentCount,
      returnedAgentCount,
      notEvaluatedAgents: sourceAgentCount - returnedAgentCount,
      evaluatedAgents: evaluatedAgents.length,
      insufficientDataAgents:
        evaluations.length - evaluatedAgents.length,
      topPerformers: evaluations.filter(
        agent => agent.status === "top_performer"
      ).length,
      solidAgents: evaluations.filter(
        agent => agent.status === "solid"
      ).length,
      agentsNeedingReview: evaluations.filter(
        agent => agent.status === "needs_review"
      ).length
    },

    rankings: evaluations,

    mode: "read_only",
    actionsTaken: [],
    requiresHumanApproval: true
  };
}
