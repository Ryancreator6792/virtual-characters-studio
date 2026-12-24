import test from "node:test";
import assert from "node:assert/strict";

import {
  buildEvidenceRecord,
  buildAnswer,
  loadOwnerCompanionEvidence,
  readEvidenceSection,
  classifyOwnerQuestion,
  handleOwnerCompanionChatRoute
} from "../src/companion/owner-companion-chat-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/chat";

function makeRequest(path = PATH, method = "GET", body) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function makeAccess(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("chat route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionChatRoute(
      makeRequest("/health"), {}, makeAccess()
    ),
    null
  );
});

test("chat page requires authenticated owner identity", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(), {}, undefined
  );
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.equal(body.error, "Unauthorized.");
  assert.match(body.correlationId, /^[0-9a-f-]{36}$/i);
  assert.equal(response.headers.get("X-Correlation-ID"), body.correlationId);
});

test("chat page rejects a non-owner identity", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, makeAccess("other@example.com")
  );
  assert.equal(response.status, 403);
});

test("GET returns a protected Persian read-only chat interface without database access", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, makeAccess()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(html, /VCS Owner Companion/);
  assert.match(html, /حالت امن فعال/);
  assert.match(html, /مدل مولد AI و عملیات اجرایی هنوز فعال نیستند/);
  assert.match(html, /شناسه پیگیری/);
  assert.match(html, /error\.correlationId=result\.correlationId\|\|response\.headers\.get\("X-Correlation-ID"\)/);
  assert.match(html, /HTTP "\+\(error\.status\|\|""\)/);
  assert.match(html, /شناسه پیگیری سرور دریافت نشد/);
});

test("unsupported methods are rejected", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "PUT"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, makeAccess()
  );
  assert.equal(response.status, 405);
});

test("POST rejects malformed and oversized messages before reading platform data", async () => {
  const env = { OWNER_ACCESS_EMAIL: OWNER_EMAIL };
  const malformed = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "   " }), env, makeAccess()
  );
  assert.equal(malformed.status, 400);

  const oversized = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "x".repeat(2001) }), env, makeAccess()
  );
  assert.equal(oversized.status, 400);
});

test("POST fails closed when the operational database is unavailable", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "وضعیت سیستم چطوره؟" }),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error, "Operations database is unavailable.");
  assert.match(body.correlationId, /^[0-9a-f-]{36}$/i);
  assert.equal(response.headers.get("X-Correlation-ID"), body.correlationId);
});

test("successful documentation answers return a server-generated correlation ID and source references", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "مجوزهای نوشتن چه وضعیتی دارند؟" }),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.match(body.correlationId, /^[0-9a-f-]{36}$/i);
  assert.equal(response.headers.get("X-Correlation-ID"), body.correlationId);
  assert.ok(body.evidence.length > 0);
  assert.ok(body.evidence.every(item => typeof item.sourceId === "string" && item.sourceId.length > 0));
});

test("question classifier recognizes supported read-only report topics", () => {
  assert.equal(classifyOwnerQuestion("وضعیت سلامت پلتفرم"), "health");
  assert.equal(classifyOwnerQuestion("فهرست ایجنت‌ها"), "agents");
  assert.equal(classifyOwnerQuestion("صف وظایف و تسک‌ها"), "queue");
  assert.equal(classifyOwnerQuestion("گزارش بودجه و هزینه"), "budget");
  assert.equal(classifyOwnerQuestion("گزارش dead letter وظایف"), "dead_letter");
  assert.equal(classifyOwnerQuestion("یک سوال خارج از محدوده"), "guidance");
  assert.equal(classifyOwnerQuestion("مجوزهای نوشتن چه وضعیتی دارند؟"), "guidance");
});

console.log("Owner Companion text chat tests passed.");

test("evidence records include provenance, timestamps, freshness, and bounded counts", () => {
  const observedAt = "2026-12-18T00:00:00.000Z";
  const operational = buildEvidenceRecord({
    label: "Agent task queue",
    sourceId: "agent_task_queue",
    section: { status: "available", data: { generatedAt: observedAt } },
    sourceType: "database_read",
    recordCount: 4
  });
  assert.deepEqual(operational, {
    label: "Agent task queue",
    sourceId: "agent_task_queue",
    sourceType: "database_read",
    status: "available",
    observedAt,
    freshness: "fresh_at_read",
    recordCount: 4
  });

  const unavailable = buildEvidenceRecord({
    label: "AI budgets",
    sourceId: "ai_budget_report",
    section: { status: "unavailable", data: null },
    sourceType: "database_read",
    recordCount: null
  });
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.observedAt, null);
  assert.equal(unavailable.freshness, "timestamp_unavailable");
  assert.equal(unavailable.recordCount, null);

  const documentation = buildEvidenceRecord({
    label: "Approved architecture document",
    sourceId: "docs/vcs-ai-companion-architecture.md",
    section: { status: "available", data: {} },
    sourceType: "versioned_document"
  });
  assert.equal(documentation.status, "available");
  assert.equal(documentation.sourceId, "docs/vcs-ai-companion-architecture.md");
  assert.equal(documentation.freshness, "versioned_document");
  assert.equal(documentation.observedAt, null);
});


test("operational evidence captures the read time independently from source timestamps", async () => {
  const staleSourceTime = "2020-01-01T00:00:00.000Z";
  const beforeRead = Date.now();
  const section = await readEvidenceSection(async () => ({
    generatedAt: staleSourceTime,
    tasks: []
  }));
  const afterRead = Date.now();

  assert.equal(section.status, "available");
  assert.equal(section.data.generatedAt, staleSourceTime);
  assert.ok(Date.parse(section.observedAt) >= beforeRead);
  assert.ok(Date.parse(section.observedAt) <= afterRead);
});

test("failed operational evidence reads have no observed timestamp", async () => {
  const section = await readEvidenceSection(async () => {
    throw new Error("simulated source outage");
  });

  assert.deepEqual(section, {
    status: "unavailable",
    data: null,
    observedAt: null
  });
});


test("evidence records expose stable source identifiers", () => {
  const evidence = buildEvidenceRecord({
    label: "System Observer",
    sourceId: "system_observer",
    section: { status: "available", data: {} },
    sourceType: "runtime_observer"
  });

  assert.equal(evidence.sourceId, "system_observer");
  assert.equal(evidence.sourceType, "runtime_observer");
});


test("dead-letter Owner Companion answer is bounded, read-only, and includes provenance", () => {
  const observedAt = "2026-12-24T08:00:00.000Z";
  const report = {
    observedAt,
    source: "agent_task_outbox + agent_tasks",
    limit: 20,
    returnedItems: 1,
    items: [{
      eventId: "evt_safe_01",
      taskId: 42,
      eventType: "agent_task.created",
      attemptCount: 8,
      availableAt: observedAt,
      createdAt: observedAt,
      task: {
        agentRole: "scriptwriter",
        taskType: "draft",
        status: "failed",
        recoveryState: "dead_letter"
      }
    }],
    safety: {
      readOnly: true,
      databaseWrites: false,
      queuePublication: false,
      taskExecution: false,
      providerCalls: false,
      sensitivePayloadsOmitted: true
    }
  };
  const section = {
    status: "available",
    data: report,
    observedAt
  };
  const result = buildAnswer("dead_letter", { deadLetter: section }, "fa");

  assert.match(result.answer, /Dead Letter/);
  assert.match(result.answer, /evt_safe_01/);
  assert.match(result.answer, /Task #42/);
  assert.match(result.answer, /2026-12-24T08:00:00.000Z/);
  assert.match(result.answer, /هیچ Task بازیابی یا اجرا نشده/);
  assert.equal(result.evidence.length, 1);
  assert.deepEqual(result.evidence[0], {
    label: "Dead-letter outbox inventory",
    sourceId: "agent_task_outbox + agent_tasks",
    sourceType: "database_read",
    status: "available",
    observedAt,
    freshness: "fresh_at_read",
    recordCount: 1
  });
  assert.doesNotMatch(result.answer, /payload_json|dedupe_key|lease_token|secret-value/i);
});

test("dead-letter Owner Companion answer fails closed when the inventory is unavailable", () => {
  const result = buildAnswer("dead_letter", {
    deadLetter: { status: "unavailable", data: null, observedAt: null }
  }, "fa");

  assert.match(result.answer, /در دسترس نیست/);
  assert.equal(result.evidence[0].status, "unavailable");
  assert.equal(result.evidence[0].observedAt, null);
  assert.equal(result.evidence[0].recordCount, null);
});


test("dead-letter intent reads only the bounded dead-letter inventory source", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind(limit) {
          assert.equal(limit, 20);
          return {
            async all() { return { results: [] }; }
          };
        }
      };
    }
  };

  const sections = await loadOwnerCompanionEvidence("dead_letter", { DB: db });

  assert.equal(statements.length, 1);
  assert.match(statements[0], /FROM agent_task_outbox AS outbox/);
  assert.match(statements[0], /INNER JOIN agent_tasks AS task/);
  assert.match(statements[0], /delivery_state = 'dead_letter'/);
  assert.doesNotMatch(statements[0], /payload_json|dedupe_key|lease_token|error_text/i);
  assert.equal(sections.deadLetter.status, "available");
  assert.equal(sections.deadLetter.data.returnedItems, 0);
  assert.equal(sections.observer.status, "not_requested");
  assert.equal(sections.queue.status, "not_requested");
  assert.equal(sections.budget.status, "not_requested");
});

test("non-operational intent does not read any operational database source", async () => {
  let prepareCalls = 0;
  const sections = await loadOwnerCompanionEvidence("guidance", {
    DB: {
      prepare() {
        prepareCalls += 1;
        throw new Error("database must not be accessed");
      }
    }
  });

  assert.equal(prepareCalls, 0);
  assert.equal(sections.observer.status, "not_requested");
  assert.equal(sections.queue.status, "not_requested");
  assert.equal(sections.budget.status, "not_requested");
  assert.equal(sections.deadLetter.status, "not_requested");
});


test("authenticated dead-letter route returns bounded read-only evidence without unrelated reads", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind(limit) {
          assert.equal(limit, 20);
          return {
            async all() {
              return { results: [{
                event_id: "evt_route_safe_01",
                task_id: 73,
                event_type: "agent_task.created",
                attempt_count: 8,
                available_at: "2026-12-24T08:00:00.000Z",
                created_at: "2026-12-24T07:00:00.000Z",
                agent_role: "scriptwriter",
                task_type: "draft",
                status: "failed",
                recovery_state: "dead_letter"
              }] };
            }
          };
        }
      };
    }
  };

  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "گزارش dead letter" }),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: db },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.intent, "dead_letter");
  assert.match(body.answer, /evt_route_safe_01/);
  assert.equal(body.evidence.length, 1);
  assert.equal(body.evidence[0].sourceId, "agent_task_outbox + agent_tasks");
  assert.equal(body.evidence[0].status, "available");
  assert.equal(body.evidence[0].recordCount, 1);
  assert.equal(body.safety.ownerAuthenticated, true);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.databaseWrites, false);
  assert.equal(body.safety.taskExecution, false);
  assert.equal(body.safety.queuePublication, false);
  assert.equal(body.safety.providerCalls, false);
  assert.equal(statements.length, 1);
  assert.doesNotMatch(statements[0], /payload_json|dedupe_key|lease_token|error_text/i);
});

test("unauthorized dead-letter requests do not access the operational database", async () => {
  let prepareCalls = 0;
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "گزارش dead letter" }),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: { prepare() { prepareCalls += 1; throw new Error("must not be reached"); } }
    },
    makeAccess("not-owner@example.com")
  );

  assert.equal(response.status, 403);
  assert.equal(prepareCalls, 0);
});

test("dead-letter route fails closed and omits operational details when its source is unavailable", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "گزارش dead letter" }),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: { prepare() { throw new Error("private database failure detail"); } }
    },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.intent, "dead_letter");
  assert.match(body.answer, /در دسترس نیست/);
  assert.equal(body.evidence.length, 1);
  assert.equal(body.evidence[0].status, "unavailable");
  assert.equal(body.evidence[0].observedAt, null);
  assert.equal(body.evidence[0].recordCount, null);
  assert.doesNotMatch(JSON.stringify(body), /private database failure detail/);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.databaseWrites, false);
  assert.equal(body.safety.taskExecution, false);
});


test("queue intent reads only the bounded prioritized task queue", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind(limit) {
          assert.equal(limit, 20);
          return { async all() { return { results: [] }; } };
        }
      };
    }
  };

  const sections = await loadOwnerCompanionEvidence("queue", { DB: db });

  assert.equal(statements.length, 1);
  assert.match(statements[0], /FROM agent_tasks/);
  assert.match(statements[0], /WHERE status = 'queued'/);
  assert.doesNotMatch(statements[0], /ai_budgets|agent_task_outbox|agent_performance/i);
  assert.equal(sections.queue.status, "available");
  assert.equal(sections.queue.data.returnedTasks, 0);
  assert.equal(sections.observer.status, "not_requested");
  assert.equal(sections.budget.status, "not_requested");
  assert.equal(sections.deadLetter.status, "not_requested");
});

test("agents intent reads only the in-memory agent registry", async () => {
  let prepareCalls = 0;
  const sections = await loadOwnerCompanionEvidence("agents", {
    DB: {
      prepare() {
        prepareCalls += 1;
        throw new Error("agent registry reads must not query D1");
      }
    }
  });

  const agents = sections.observer.data.operations.agentRegistry.agents;
  assert.equal(prepareCalls, 0);
  assert.equal(sections.observer.status, "available");
  assert.ok(Array.isArray(agents));
  assert.ok(agents.length > 0);
  assert.equal(sections.queue.status, "not_requested");
  assert.equal(sections.budget.status, "not_requested");
  assert.equal(sections.deadLetter.status, "not_requested");
});

test("unauthorized agents route is rejected before registry evidence is returned", async () => {
  let prepareCalls = 0;
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "فهرست ایجنت‌ها" }),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: {
        prepare() {
          prepareCalls += 1;
          throw new Error("unauthorized request must not reach operational data");
        }
      }
    },
    makeAccess("not-owner@example.com")
  );

  assert.equal(response.status, 403);
  assert.equal(prepareCalls, 0);
  const body = await response.json();
  assert.equal(body.success, undefined);
  assert.equal(body.evidence, undefined);
});

test("authenticated agents route works without a D1 binding", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "فهرست ایجنت‌ها" }),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.intent, "agents");
  assert.equal(body.evidence.length, 1);
  assert.equal(body.evidence[0].sourceId, "system_observer.agent_registry");
  assert.equal(body.evidence[0].status, "available");
  assert.match(body.answer, /Registered:|تعداد ثبت‌شده/);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.databaseWrites, false);
});

test("health answer cites only the Observer report it requested", () => {
  const observedAt = "2026-12-24T08:00:00.000Z";
  const result = buildAnswer("health", {
    observer: {
      status: "available",
      observedAt,
      data: {
        systemStatus: "healthy",
        generatedAt: observedAt,
        checks: [],
        findings: []
      }
    },
    queue: { status: "not_requested", data: null, observedAt: null },
    budget: { status: "not_requested", data: null, observedAt: null }
  }, "fa");

  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].sourceId, "system_observer");
  assert.equal(result.evidence[0].status, "available");
});

test("budget intent reads only the AI budget report", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind(...values) {
          assert.deepEqual(values, [null, null, null, null]);
          return { async all() { return { results: [] }; } };
        }
      };
    }
  };

  const sections = await loadOwnerCompanionEvidence("budget", { DB: db });

  assert.equal(statements.length, 1);
  assert.match(statements[0], /FROM ai_budgets b/);
  assert.match(statements[0], /FROM ai_budget_reservations/);
  assert.doesNotMatch(statements[0], /agent_tasks|agent_task_outbox|agent_performance/i);
  assert.equal(sections.budget.status, "available");
  assert.deepEqual(sections.budget.data.budgets, []);
  assert.equal(sections.observer.status, "not_requested");
  assert.equal(sections.queue.status, "not_requested");
  assert.equal(sections.deadLetter.status, "not_requested");
});


test("queue answer distinguishes total, role-field presence, missing role and page counts", () => {
  const result = buildAnswer("queue", {
    observer: { status: "not_requested", data: null, observedAt: null },
    queue: {
      status: "available",
      observedAt: "2026-12-24T12:00:00.000Z",
      data: {
        totalQueuedTasks: 42,
        queuedTasksWithNonemptyRole: 37,
        unattributedQueuedTasks: 5,
        returnedTasks: 20,
        tasks: [],
        policy: { automaticExecution: false }
      }
    },
    budget: { status: "not_requested", data: null, observedAt: null }
  }, "fa");

  assert.match(result.answer, /کل وظایف queued: 42/);
  assert.match(result.answer, /دارای مقدار نقش \\(غیرخالی\\): 37/);
  assert.match(result.answer, /فاقد مقدار نقش: 5/);
  assert.match(result.answer, /نمایش‌داده‌شده در صفحه فعلی: 20/);
  assert.match(result.answer, /بررسی انسانی/);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].status, "available");
});
