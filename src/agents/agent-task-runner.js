
import {
  getAgentTask,
  claimAgentTask,
  completeAgentTask,
  failAgentTask
} from "./agent-task-engine.js";

import {
  getAgent,
  isAgentPermissionGranted,
  AGENT_REGISTRY_VERSION,
  listAgents
} from "./agent-registry.js";

import {
  getAgentTaskSummary
} from "./agent-task-store.js";

import {
  runObserverChecks
} from "./observer-checks.js";

const TASK_HANDLERS = {
  system_health_check: {
    agentId: "system_observer",
    permission: "read_health",
    execute: async ({ env }) => {
      return runObserverChecks({ env });
    }
  },

  agent_registry_snapshot: {
    agentId: "system_observer",
    permission: "read_agent_registry",
    execute: async () => {
      const agents = listAgents();

      return {
        registryVersion: AGENT_REGISTRY_VERSION,
        totalAgents: agents.length,
        enabledAgents: agents.filter(agent => agent.enabled).length,
        agents: agents.map(agent => ({
          id: agent.id,
          name: agent.name,
          department: agent.department,
          enabled: agent.enabled,
          autonomy: agent.autonomy
        }))
      };
    }
  },

  task_queue_summary: {
    agentId: "system_observer",
    permission: "read_task",
    execute: async ({ db }) => {
      return getAgentTaskSummary({ db });
    }
  }
};

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
}

function validateAgent(agentId) {
  if (
    typeof agentId !== "string" ||
    !agentId.trim()
  ) {
    throw new Error("A valid agentId is required.");
  }

  const agent = getAgent(agentId);

  if (!agent || !agent.enabled) {
    throw new Error("Agent is unavailable.");
  }

  return agent;
}

export async function runAgentTask({
  db,
  env,
  taskId,
  agentId
} = {}) {
  validateDatabase(db);

  const agent = validateAgent(agentId);

  const existingTask = await getAgentTask({
    db,
    taskId
  });

  if (!existingTask) {
    return {
      executed: false,
      reason: "task_not_found",
      task: null
    };
  }

  if (existingTask.agentId !== agent.id) {
    return {
      executed: false,
      reason: "agent_mismatch",
      task: existingTask
    };
  }

  if (existingTask.status !== "queued") {
    return {
      executed: false,
      reason: "task_not_queued",
      task: existingTask
    };
  }

  const handler = TASK_HANDLERS[existingTask.taskType];

  if (!handler) {
    return {
      executed: false,
      reason: "unsupported_task_type",
      task: existingTask
    };
  }

  if (handler.agentId !== agent.id) {
    return {
      executed: false,
      reason: "agent_not_allowed_for_task",
      task: existingTask
    };
  }

  if (
    !isAgentPermissionGranted(
      agent.id,
      handler.permission
    )
  ) {
    return {
      executed: false,
      reason: "permission_not_granted",
      task: existingTask
    };
  }

  const claim = await claimAgentTask({
    db,
    taskId,
    agentId: agent.id
  });

  if (!claim.claimed) {
    return {
      executed: false,
      reason: "task_not_claimable",
      task: claim.task
    };
  }

  try {
    const outputData = await handler.execute({
      db,
      env,
      task: claim.task
    });

    const completed = await completeAgentTask({
      db,
      taskId,
      agentId: agent.id,
      outputData
    });

    return {
      executed: true,
      task: completed.task
    };
  } catch {
    try {
      const failed = await failAgentTask({
        db,
        taskId,
        agentId: agent.id,
        errorMessage: "Task execution failed."
      });

      return {
        executed: false,
        failed: true,
        reason: "task_execution_failed",
        task: failed.task
      };
    } catch {
      return {
        executed: false,
        failed: true,
        reason: "task_failure_recording_failed",
        taskId
      };
    }
  }
}
