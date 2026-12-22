import test from "node:test";
import assert from "node:assert/strict";

import {
  AI_LANGUAGE_DEFAULTS,
  resolveAiLanguagePreference
} from "../src/i18n/ai-language-policy.js";
import {
  COMPANION_SUPPORTED_LOCALES,
  createCompanionIncidentReport,
  createCompanionSessionContext
} from "../src/companion/companion-contracts.js";

const ownerPrincipal = {
  authenticated: true,
  type: "owner",
  id: "owner-1"
};

const customerPrincipal = {
  authenticated: true,
  type: "customer",
  id: "customer-42",
  locale: "tr"
};

test("supported locale contract contains the ten approved locales", () => {
  assert.deepEqual(COMPANION_SUPPORTED_LOCALES, [
    "en", "es", "pt-BR", "de", "fr", "ru", "fa", "ar", "tr", "zh-CN"
  ]);
});

test("language defaults are independent for each AI context", () => {
  assert.deepEqual(AI_LANGUAGE_DEFAULTS, {
    owner_companion: "fa",
    customer_companion: "en",
    platform_agent: "en",
    platform_character: "en"
  });

  assert.equal(resolveAiLanguagePreference({ scope: "platform_agent" }).locale, "en");
  assert.equal(resolveAiLanguagePreference({ scope: "platform_character" }).locale, "en");
  assert.equal(resolveAiLanguagePreference({ scope: "owner_companion" }).locale, "fa");
  assert.equal(resolveAiLanguagePreference({ scope: "platform_agent", locale: "fa" }).locale, "fa");
  assert.equal(resolveAiLanguagePreference({ scope: "platform_character", locale: "ru" }).locale, "ru");
  assert.equal(resolveAiLanguagePreference({ scope: "customer_companion" }).locale, "en");
  assert.throws(() => resolveAiLanguagePreference({ scope: "unknown" }), /Unsupported AI language scope/);
});

test("owner context defaults to Persian and is read-only", () => {
  const context = createCompanionSessionContext({
    principal: ownerPrincipal,
    mode: "owner"
  });

  assert.equal(context.mode, "owner");
  assert.equal(context.scope, "owner_operations");
  assert.equal(context.locale, "fa");
  assert.equal(context.permissions.readOnly, true);
  assert.equal(context.permissions.databaseWrites, false);
  assert.equal(context.permissions.taskExecution, false);
  assert.equal(context.permissions.aiCalls, false);
  assert.equal(context.permissions.paidServices, false);
  assert.equal(context.permissions.budgetChanges, false);
  assert.equal(context.permissions.audioRetention, false);
  assert.ok(context.capabilities.includes("read_platform_health"));
  assert.ok(!context.capabilities.includes("read_own_workflow"));
});

test("customer context is scoped to the current customer and selected locale", () => {
  const context = createCompanionSessionContext({
    principal: customerPrincipal,
    mode: "customer"
  });

  assert.equal(context.scope, "customer_self");
  assert.equal(context.principalId, "customer-42");
  assert.equal(context.locale, "tr");
  assert.ok(context.capabilities.includes("read_own_workflow"));
  assert.ok(!context.capabilities.includes("read_platform_health"));
});

test("explicit voice consent is represented without enabling audio retention", () => {
  const context = createCompanionSessionContext({
    principal: ownerPrincipal,
    mode: "owner",
    consent: {
      voiceInput: true,
      voiceOutput: true,
      audioRetention: true
    }
  });

  assert.equal(context.consent.voiceInput, true);
  assert.equal(context.consent.voiceOutput, true);
  assert.equal(context.permissions.microphoneAccess, true);
  assert.equal(context.permissions.audioPlayback, true);
  assert.equal(context.consent.audioRetention, false);
  assert.equal(context.permissions.audioRetention, false);
});

test("unverified, missing, or mismatched principals are rejected", () => {
  assert.throws(() => createCompanionSessionContext(), /verified principal/);
  assert.throws(() => createCompanionSessionContext({
    principal: { ...ownerPrincipal, authenticated: false },
    mode: "owner"
  }), /not authenticated/);
  assert.throws(() => createCompanionSessionContext({
    principal: ownerPrincipal,
    mode: "customer"
  }), /does not match/);
  assert.throws(() => createCompanionSessionContext({
    principal: { authenticated: true, type: "unknown", id: "x" },
    mode: "unknown"
  }), /Unsupported principal/);
});

test("unsupported locales safely fall back by context", () => {
  const owner = createCompanionSessionContext({
    principal: ownerPrincipal,
    mode: "owner",
    locale: "xx"
  });
  const customer = createCompanionSessionContext({
    principal: customerPrincipal,
    mode: "customer",
    locale: "xx"
  });

  assert.equal(owner.locale, "fa");
  assert.equal(customer.locale, "en");
});

test("incident report validates fields and produces a structured read-only handoff", () => {
  const report = createCompanionIncidentReport({
    title: "Worker route failure",
    severity: "critical",
    component: "owner-operations",
    route: "/api/admin/owner-operations",
    taskId: 17,
    observedAt: "2026-12-14T17:00:00.000Z",
    lastObservedAt: "2026-12-14T17:05:00.000Z",
    errorExcerpt: "Bearer abc123secret api_key=sk-live-value request failed",
    evidenceSource: "GitHub Actions run 123",
    verificationStatus: "verified",
    impact: "Owner dashboard cannot load.",
    checksCompleted: ["Reproduced the route failure", "Checked the workflow log"],
    nextDiagnosticStep: "Inspect the failing request handler.",
    actionsNotTaken: ["No production configuration was changed."]
  });

  assert.equal(report.schemaVersion, "1.0.0");
  assert.equal(report.severity, "critical");
  assert.equal(report.verificationStatus, "verified");
  assert.match(report.errorExcerpt, /Bearer \[REDACTED\]/);
  assert.match(report.errorExcerpt, /api_key=\[REDACTED\]/);
  assert.deepEqual(report.actionsTaken, []);
  assert.equal(report.actionsNotTaken.length, 1);
});

test("incident report rejects missing evidence and invalid timestamps", () => {
  assert.throws(() => createCompanionIncidentReport({}), /Observed timestamp/);
  assert.throws(() => createCompanionIncidentReport({
    title: "Failure",
    component: "worker",
    observedAt: "not-a-date",
    evidenceSource: "CI",
    impact: "Unknown",
    nextDiagnosticStep: "Inspect logs"
  }), /valid date/);
});

test("incident report bounds list sizes and text lengths", () => {
  assert.throws(() => createCompanionIncidentReport({
    title: "Failure",
    component: "worker",
    observedAt: "2026-12-14T17:00:00.000Z",
    evidenceSource: "CI",
    impact: "Unknown",
    nextDiagnosticStep: "Inspect logs",
    checksCompleted: Array.from({ length: 21 }, (_, index) => "check-" + index)
  }), /at most 20 items/);
});
