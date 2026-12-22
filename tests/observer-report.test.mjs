
import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeObserverFinding,
  createObserverReport
} from "../src/agents/observer-report.js";

const FIXED_DATE = "2026-12-01T20:00:00.000Z";

test("normalizes a valid observer finding", () => {
  const finding = normalizeObserverFinding({
    severity: "warning",
    source: "cloudflare",
    title: "High response time",
    description: "The response time is above the expected threshold.",
    detectedAt: FIXED_DATE
  });

  assert.equal(finding.severity, "warning");
  assert.equal(finding.source, "cloudflare");
  assert.equal(finding.title, "High response time");
  assert.equal(finding.detectedAt, FIXED_DATE);
  assert.equal(finding.requiresHumanReview, false);
});

test("critical findings always require human review", () => {
  const finding = normalizeObserverFinding({
    severity: "critical",
    source: "database",
    title: "Database unavailable",
    description: "The database health check failed."
  });

  assert.equal(finding.severity, "critical");
  assert.equal(finding.requiresHumanReview, true);
});

test("unknown severity safely defaults to info", () => {
  const finding = normalizeObserverFinding({
    severity: "unexpected",
    source: "system",
    title: "Unknown severity",
    description: "Testing severity normalization."
  });

  assert.equal(finding.severity, "info");
});

test("finding text is trimmed and length-limited", () => {
  const finding = normalizeObserverFinding({
    source: `  ${"s".repeat(150)}  `,
    title: `  ${"t".repeat(250)}  `,
    description: `  ${"d".repeat(1200)}  `
  });

  assert.equal(finding.source.length, 100);
  assert.equal(finding.title.length, 200);
  assert.equal(finding.description.length, 1000);
});

test("finding rejects missing required fields", () => {
  assert.throws(
    () => normalizeObserverFinding({}),
    /Finding source is required/
  );

  assert.throws(
    () => normalizeObserverFinding({
      source: "system",
      description: "Missing title."
    }),
    /Finding title is required/
  );

  assert.throws(
    () => normalizeObserverFinding({
      source: "system",
      title: "Missing description"
    }),
    /Finding description is required/
  );
});

test("finding rejects non-object input", () => {
  assert.throws(
    () => normalizeObserverFinding(null),
    /Finding must be an object/
  );

  assert.throws(
    () => normalizeObserverFinding([]),
    /Finding must be an object/
  );
});

test("creates a valid read-only observer report", () => {
  const report = createObserverReport({
    systemStatus: "degraded",
    generatedAt: FIXED_DATE,
    findings: [
      {
        severity: "critical",
        source: "database",
        title: "Database issue",
        description: "Database check failed."
      },
      {
        severity: "warning",
        source: "worker",
        title: "Slow response",
        description: "Worker response time increased."
      },
      {
        severity: "info",
        source: "github",
        title: "New commit",
        description: "A new commit was detected."
      }
    ],
    checks: [
      {
        name: "Worker health",
        status: "healthy",
        checkedAt: FIXED_DATE
      },
      {
        name: "Database health",
        status: "degraded"
      }
    ]
  });

  assert.equal(report.schemaVersion, "1.0.0");
  assert.equal(report.observer, "system_observer");
  assert.equal(report.mode, "read_only");
  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.generatedAt, FIXED_DATE);

  assert.equal(report.summary.totalFindings, 3);
  assert.equal(report.summary.critical, 1);
  assert.equal(report.summary.warnings, 1);
  assert.equal(report.summary.requiresHumanReview, true);

  assert.equal(report.checks.length, 2);
  assert.equal(report.checks[1].checkedAt, FIXED_DATE);

  assert.deepEqual(report.actionsTaken, []);
  assert.equal(report.requiresHumanApproval, true);
});

test("empty report uses safe defaults", () => {
  const report = createObserverReport({
    generatedAt: FIXED_DATE
  });

  assert.equal(report.systemStatus, "unknown");
  assert.equal(report.summary.totalFindings, 0);
  assert.equal(report.summary.critical, 0);
  assert.equal(report.summary.warnings, 0);
  assert.equal(report.summary.requiresHumanReview, false);
  assert.deepEqual(report.checks, []);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(report.actionsTaken, []);
});

test("invalid system status is rejected", () => {
  assert.throws(
    () => createObserverReport({
      systemStatus: "active"
    }),
    /Invalid system status/
  );
});

test("invalid report date is rejected", () => {
  assert.throws(
    () => createObserverReport({
      generatedAt: "not-a-date"
    }),
    /Invalid report generation date/
  );
});

test("findings and checks must be arrays within the limit", () => {
  assert.throws(
    () => createObserverReport({
      findings: Array(101).fill({})
    }),
    /Findings must be an array/
  );

  assert.throws(
    () => createObserverReport({
      checks: Array(101).fill({})
    }),
    /Checks must be an array/
  );

  assert.throws(
    () => createObserverReport({
      findings: {}
    }),
    /Findings must be an array/
  );
});

test("invalid checks are rejected", () => {
  assert.throws(
    () => createObserverReport({
      checks: [null]
    }),
    /Each check must be an object/
  );

  assert.throws(
    () => createObserverReport({
      checks: [{}]
    }),
    /Check name is required/
  );
});

test("unknown check status defaults to unknown", () => {
  const report = createObserverReport({
    generatedAt: FIXED_DATE,
    checks: [
      {
        name: "External service",
        status: "unexpected"
      }
    ]
  });

  assert.equal(report.checks[0].status, "unknown");
});

console.log("Observer Report tests passed.");
console.log("Read-only report schema verified.");
