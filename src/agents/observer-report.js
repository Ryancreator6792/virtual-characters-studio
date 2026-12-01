
const SEVERITIES = ["info", "warning", "critical"];
const STATUSES = ["healthy", "degraded", "unhealthy", "unknown"];

function cleanText(value, maxLength = 500) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function validDate(value) {
  if (typeof value !== "string") return false;
  return Number.isFinite(Date.parse(value));
}

export function normalizeObserverFinding(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Finding must be an object.");
  }

  const severity = SEVERITIES.includes(input.severity)
    ? input.severity
    : "info";

  const source = cleanText(input.source, 100);
  const title = cleanText(input.title, 200);
  const description = cleanText(input.description, 1000);

  if (!source) throw new Error("Finding source is required.");
  if (!title) throw new Error("Finding title is required.");
  if (!description) throw new Error("Finding description is required.");

  return {
    severity,
    source,
    title,
    description,
    detectedAt: validDate(input.detectedAt)
      ? input.detectedAt
      : new Date().toISOString(),
    requiresHumanReview: severity === "critical" ||
      input.requiresHumanReview === true
  };
}

export function createObserverReport({
  systemStatus = "unknown",
  findings = [],
  checks = [],
  generatedAt = new Date().toISOString()
} = {}) {
  if (!STATUSES.includes(systemStatus)) {
    throw new Error("Invalid system status.");
  }

  if (!Array.isArray(findings) || findings.length > 100) {
    throw new Error("Findings must be an array with at most 100 items.");
  }

  if (!Array.isArray(checks) || checks.length > 100) {
    throw new Error("Checks must be an array with at most 100 items.");
  }

  if (!validDate(generatedAt)) {
    throw new Error("Invalid report generation date.");
  }

  const normalizedFindings = findings.map(normalizeObserverFinding);

  const normalizedChecks = checks.map((check) => {
    if (!check || typeof check !== "object" || Array.isArray(check)) {
      throw new Error("Each check must be an object.");
    }

    const name = cleanText(check.name, 120);

    if (!name) {
      throw new Error("Check name is required.");
    }

    const status = STATUSES.includes(check.status)
      ? check.status
      : "unknown";

    return {
      name,
      status,
      checkedAt: validDate(check.checkedAt)
        ? check.checkedAt
        : generatedAt
    };
  });

  const summary = {
    totalFindings: normalizedFindings.length,
    critical: normalizedFindings.filter(
      item => item.severity === "critical"
    ).length,
    warnings: normalizedFindings.filter(
      item => item.severity === "warning"
    ).length,
    requiresHumanReview: normalizedFindings.some(
      item => item.requiresHumanReview
    )
  };

  return {
    schemaVersion: "1.0.0",
    observer: "system_observer",
    mode: "read_only",
    systemStatus,
    generatedAt,
    summary,
    checks: normalizedChecks,
    findings: normalizedFindings,
    actionsTaken: [],
    requiresHumanApproval: true
  };
}
