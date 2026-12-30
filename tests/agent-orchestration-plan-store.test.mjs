import test from "node:test";
import assert from "node:assert/strict";
import { persistAgentOrchestrationPlan } from "../src/agents/agent-orchestration-plan-store.js";

function createFakeD1() {
  const plans = new Map(), tasks = new Map();
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (!sql.includes("FROM agent_orchestration_plans")) return null;
          return [...plans.values()].find(row => row.idempotency_key === values[0]) ?? null;
        },
        async all() {
          if (!sql.includes("FROM agent_orchestration_tasks")) return { results: [] };
          return { results: (tasks.get(values[0]) ?? []).slice().sort((a,b) => a.ordinal-b.ordinal) };
        },
        _sql: sql, _values: () => values
      };
    },
    async batch(statements) {
      for (const statement of statements) {
        const sql = statement._sql, v = statement._values();
        if (sql.includes("INSERT INTO agent_orchestration_plans")) {
          if (![...plans.values()].some(row => row.idempotency_key === v[1])) {
            plans.set(v[0], { id:v[0], idempotency_key:v[1], schema_version:v[2], goal:v[3],
              status:"planned", budget_units:v[4], total_estimated_cost_units:v[5],
              deadline_at:v[6], created_by:v[7], plan_json:v[8], created_at:"2026-12-30 00:00:00" });
          }
        } else if (sql.includes("INSERT INTO agent_orchestration_tasks")) {
          const [id,planId,taskKey,ordinal,capability,dependenciesJson,assignedAgentId,status,
            reason,cost,attempts,approval,conditionPlanId,planJson,emptyPlanId] = v;
          const stored = plans.get(conditionPlanId);
          if (stored?.plan_json === planJson && !(tasks.get(emptyPlanId)?.length)) {
            const rows = tasks.get(planId) ?? [];
            rows.push({ id,task_key:taskKey,ordinal,capability,dependencies_json:dependenciesJson,
              assigned_agent_id:assignedAgentId,status,reason,estimated_cost_units:cost,
              max_attempts:attempts,requires_owner_approval:approval });
            tasks.set(planId, rows);
          }
        }
      }
    }
  };
  return db;
}
const plan = {
  schemaVersion:"1.0.0", goal:"Prepare a safe engineering change",
  deadlineAt:"2026-12-31T12:00:00.000Z", budgetUnits:10, totalEstimatedCostUnits:3,
  policy:{automaticExecution:false,automaticAssignment:false},
  tasks:[
    {taskId:"diagnose",capability:"error_detection",dependencies:[],assignedAgentId:"system_observer",
      status:"planned",reason:"eligible_agent_selected",estimatedCostUnits:2,maxAttempts:2,requiresOwnerApproval:false},
    {taskId:"review",capability:"content_review",dependencies:["diagnose"],assignedAgentId:"quality_reviewer",
      status:"planned",reason:"eligible_agent_selected",estimatedCostUnits:1,maxAttempts:1,requiresOwnerApproval:false}
  ]
};
function uuidFactory() {
  let next=1;
  return {randomUUID:()=>"00000000-0000-4000-8000-"+String(next++).padStart(12,"0")};
}
test("persists a dependency-ordered task graph and verifies the stored snapshot", async () => {
  const result=await persistAgentOrchestrationPlan({db:createFakeD1(),plan,
    idempotencyKey:"goal:engineering-001",cryptoProvider:uuidFactory()});
  assert.equal(result.created,true);
  assert.equal(result.plan.tasks.length,2);
  assert.deepEqual(result.plan.tasks[1].dependencies,["diagnose"]);
  assert.equal(result.plan.tasks[1].ordinal,1);
});
test("rejects idempotency-key reuse with a different plan", async () => {
  const db=createFakeD1();
  await persistAgentOrchestrationPlan({db,plan,idempotencyKey:"goal:engineering-002",cryptoProvider:uuidFactory()});
  await assert.rejects(persistAgentOrchestrationPlan({db,plan:{...plan,goal:"Different goal"},
    idempotencyKey:"goal:engineering-002",cryptoProvider:uuidFactory()}),/Idempotency key conflict/);
});
test("rejects a plan that enables automatic execution", async () => {
  await assert.rejects(persistAgentOrchestrationPlan({db:createFakeD1(),
    plan:{...plan,policy:{automaticExecution:true,automaticAssignment:false}},
    idempotencyKey:"goal:engineering-003",cryptoProvider:uuidFactory()}),/enables automatic execution/);
});
test("requires atomic D1 batch support", async () => {
  await assert.rejects(persistAgentOrchestrationPlan({db:{prepare:()=>({})},plan,
    idempotencyKey:"goal:engineering-004",cryptoProvider:uuidFactory()}),/atomic batch/);
});
