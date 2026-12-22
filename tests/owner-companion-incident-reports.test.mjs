import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCompanionIncidentReports,
  formatCompanionIncidentReports
} from "../src/companion/owner-companion-incident-reports.js";

const observedAt = "2026-12-18T10:00:00.000Z";

test("verified Observer findings become structured incident handoffs", () => {
  const reports = buildCompanionIncidentReports({
    generatedAt: observedAt,
    checks: [
      { name: "D1 database connectivity", status: "unhealthy" },
      { name: "Agent registry", status: "healthy" }
    ],
    findings: [{
      severity: "critical",
      source: "database",
      title: "Database connectivity check failed",
      description: "Bearer secret-value query failed.",
      detectedAt: observedAt
    }]
  });

  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, "critical");
  assert.equal(reports[0].component, "database");
  assert.equal(reports[0].verificationStatus, "verified");
  assert.match(reports[0].errorExcerpt, /Bearer \[REDACTED\]/);
  assert.equal(reports[0].checksCompleted.length, 2);
  assert.equal(reports[0].actionsTaken.length, 0);
  assert.ok(reports[0].actionsNotTaken.length >= 3);
});

test("missing or malformed Observer evidence never creates a guessed report", () => {
  assert.deepEqual(buildCompanionIncidentReports(null), []);
  assert.deepEqual(buildCompanionIncidentReports({ findings: [] }), []);
  assert.deepEqual(buildCompanionIncidentReports({
    generatedAt: "not-a-date",
    findings: [{ title: "Guess", description: "No evidence" }]
  }), []);
});

test("invalid individual findings are safely skipped and output is bounded", () => {
  const findings = Array.from({ length: 25 }, (_, index) => ({
    severity: "unknown",
    source: "observer",
    title: "Finding " + index,
    description: "Observed condition",
    detectedAt: observedAt
  }));
  findings.unshift(null);

  const reports = buildCompanionIncidentReports({
    generatedAt: observedAt,
    findings
  });
  assert.equal(reports.length, 20);
  assert.equal(reports[0].severity, "warning");
});

test("handoff formatter includes provenance and explicit no-remediation statement", () => {
  const reports = buildCompanionIncidentReports({
    generatedAt: observedAt,
    findings: [{
      severity: "warning",
      source: "agent_tasks",
      title: "Failed agent tasks detected",
      description: "The queue contains failed tasks.",
      detectedAt: observedAt
    }]
  });
  const text = formatCompanionIncidentReports(reports, "fa");
  assert.match(text, /گزارش‌های فنی ساختاریافته/);
  assert.match(text, /System Observer finding: agent_tasks/);
  assert.match(text, /هیچ اقدامی برای اصلاح انجام نشده است/);
});
