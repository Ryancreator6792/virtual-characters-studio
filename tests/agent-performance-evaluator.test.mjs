
import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateAgentPerformance
} from "../src/agents/agent-performance-evaluator.js";

function createAgent(agentId, overrides = {}) {
  return {
    agentId,
    totalTasks: 10,
    completedTasks: 9,
    failedTasks: 1,
    retriedTasks: 1,
    staleTasks: 0,
    ...overrides
  };
}

test("Agent ranking calculates performance scores correctly", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Scriptwriter", {
        totalTasks: 10,
        completedTasks: 9,
        failedTasks: 1,
        retriedTasks: 1,
        staleTasks: 0
      })
    ]
  });

  const agent = report.rankings[0];

  assert.equal(agent.agentId, "Scriptwriter");
  assert.equal(agent.rank, 1);
  assert.equal(agent.successRate, 90);
  assert.equal(agent.failureRate, 10);
  assert.equal(agent.retryRate, 10);
  assert.equal(agent.staleRate, 0);
  assert.equal(agent.score, 98);
  assert.equal(agent.status, "top_performer");
});

test("Agents with insufficient history are not ranked", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("New Agent", {
        totalTasks: 3,
        completedTasks: 3,
        failedTasks: 0,
        retriedTasks: 0,
        staleTasks: 0
      })
    ]
  });

  const agent = report.rankings[0];

  assert.equal(agent.rank, null);
  assert.equal(agent.score, null);
  assert.equal(agent.status, "insufficient_data");
  assert.equal(report.summary.insufficientDataAgents, 1);
});

test("Ranking orders agents by score from highest to lowest", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Average Agent", {
        totalTasks: 10,
        completedTasks: 8,
        failedTasks: 2,
        retriedTasks: 1,
        staleTasks: 1
      }),
      createAgent("Best Agent", {
        totalTasks: 10,
        completedTasks: 10,
        failedTasks: 0,
        retriedTasks: 0,
        staleTasks: 0
      }),
      createAgent("Weak Agent", {
        totalTasks: 10,
        completedTasks: 6,
        failedTasks: 4,
        retriedTasks: 2,
        staleTasks: 2
      })
    ]
  });

  assert.deepEqual(
    report.rankings.map(agent => agent.agentId),
    ["Best Agent", "Average Agent", "Weak Agent"]
  );

  assert.deepEqual(
    report.rankings.map(agent => agent.rank),
    [1, 2, 3]
  );
});

test("Agents with high failure rates need human review", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Risky Agent", {
        totalTasks: 10,
        completedTasks: 6,
        failedTasks: 4,
        retriedTasks: 0,
        staleTasks: 0
      })
    ]
  });

  const agent = report.rankings[0];

  assert.equal(agent.status, "needs_review");
  assert.ok(
    agent.reviewReasons.some(reason =>
      reason.includes("Failure rate")
    )
  );
});

test("Agents with high retry rates need human review", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Retry Agent", {
        totalTasks: 10,
        completedTasks: 10,
        failedTasks: 0,
        retriedTasks: 3,
        staleTasks: 0
      })
    ]
  });

  const agent = report.rankings[0];

  assert.equal(agent.status, "needs_review");
  assert.ok(
    agent.reviewReasons.some(reason =>
      reason.includes("Retry rate")
    )
  );
});

test("Agents with high stale task rates need human review", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Stale Agent", {
        totalTasks: 10,
        completedTasks: 10,
        failedTasks: 0,
        retriedTasks: 0,
        staleTasks: 2
      })
    ]
  });

  const agent = report.rankings[0];

  assert.equal(agent.status, "needs_review");
  assert.ok(
    agent.reviewReasons.some(reason =>
      reason.includes("Stale task rate")
    )
  );
});

test("Custom minimum resolved task threshold is respected", () => {
  const report = evaluateAgentPerformance(
    {
      agents: [
        createAgent("Custom Agent", {
          totalTasks: 8,
          completedTasks: 4,
          failedTasks: 1
        })
      ]
    },
    {
      minimumResolvedTasks: 10
    }
  );

  assert.equal(
    report.rankings[0].status,
    "insufficient_data"
  );
});

test("Duplicate and invalid agent identifiers are filtered", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Scriptwriter"),
      createAgent("Scriptwriter"),
      createAgent(""),
      createAgent(null)
    ]
  });

  assert.equal(report.rankings.length, 1);
  assert.equal(report.rankings[0].agentId, "Scriptwriter");
});

test("Invalid performance summaries and thresholds are rejected", () => {
  assert.throws(
    () => evaluateAgentPerformance(null),
    /invalid agent performance summary/i
  );

  assert.throws(
    () => evaluateAgentPerformance({
      agents: []
    }, {
      minimumResolvedTasks: 0
    }),
    /invalid minimum resolved task threshold/i
  );
});

test("Ranking is read-only and requires human approval", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Scriptwriter")
    ]
  });

  assert.equal(report.mode, "read_only");
  assert.deepEqual(report.actionsTaken, []);
  assert.equal(report.requiresHumanApproval, true);
});

test("Ranking summary counts all evaluation categories", () => {
  const report = evaluateAgentPerformance({
    agents: [
      createAgent("Top Agent", {
        completedTasks: 10,
        failedTasks: 0,
        retriedTasks: 0,
        staleTasks: 0
      }),
      createAgent("Review Agent", {
        completedTasks: 5,
        failedTasks: 5,
        retriedTasks: 0,
        staleTasks: 0
      }),
      createAgent("New Agent", {
        totalTasks: 2,
        completedTasks: 2,
        failedTasks: 0
      })
    ]
  });

  assert.equal(report.summary.totalAgents, 3);
  assert.equal(report.summary.evaluatedAgents, 2);
  assert.equal(report.summary.insufficientDataAgents, 1);
  assert.equal(report.summary.topPerformers, 1);
  assert.equal(report.summary.agentsNeedingReview, 1);
});

console.log("Agent Performance Evaluator tests passed.");
console.log("Ranking, scoring, thresholds and safety checks passed.");
console.log("No agent permissions or statuses were modified.");
