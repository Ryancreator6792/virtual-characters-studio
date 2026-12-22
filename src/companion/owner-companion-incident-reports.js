import { createCompanionIncidentReport } from "./companion-contracts.js";

const SAFE_ACTIONS_NOT_TAKEN = Object.freeze([
  "No database writes or task mutations were performed.",
  "No production configuration, permissions, or budgets were changed.",
  "No paid provider, external communication, or repair action was initiated."
]);

function validTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/**
 * Convert verified System Observer findings into bounded, structured handoffs.
 * This function is pure: it does not query storage or execute remediation.
 */
export function buildCompanionIncidentReports(observerReport) {
  if (!observerReport || typeof observerReport !== "object" ||
      !Array.isArray(observerReport.findings)) {
    return [];
  }

  const generatedAt = validTimestamp(observerReport.generatedAt)
    ? observerReport.generatedAt
    : null;
  if (!generatedAt) return [];

  const checks = Array.isArray(observerReport.checks)
    ? observerReport.checks.slice(0, 20).map(check =>
        String(check.name || "Unnamed check") + ": " +
        String(check.status || "unknown"))
    : [];

  // Filter malformed entries before applying the output cap. Otherwise an
  // invalid item near the start would consume a slot and hide a valid finding.
  const findings = observerReport.findings
    .filter(finding => finding && typeof finding === "object")
    .slice(0, 20);

  return findings.flatMap(finding => {
    const observedAt = validTimestamp(finding.detectedAt)
      ? finding.detectedAt
      : generatedAt;
    const severity = ["info", "warning", "critical"].includes(finding.severity)
      ? finding.severity
      : "warning";
    const source = typeof finding.source === "string" && finding.source.trim()
      ? finding.source.trim()
      : "system_observer";
    const title = typeof finding.title === "string" && finding.title.trim()
      ? finding.title.trim()
      : "Unlabeled Observer finding";
    const description = typeof finding.description === "string" && finding.description.trim()
      ? finding.description.trim()
      : "The Observer returned a finding without a description.";

    try {
      return [createCompanionIncidentReport({
        title,
        severity,
        component: source,
        observedAt,
        lastObservedAt: observedAt,
        errorExcerpt: description,
        evidenceSource: "System Observer finding: " + source,
        verificationStatus: "verified",
        impact: description,
        checksCompleted: checks,
        nextDiagnosticStep: "Review the cited Observer finding and inspect the owning component before deciding on remediation.",
        actionsNotTaken: SAFE_ACTIONS_NOT_TAKEN
      })];
    } catch {
      return [];
    }
  });
}

export function formatCompanionIncidentReports(reports, locale = "fa") {
  if (!Array.isArray(reports) || reports.length === 0) return "";
  const fa = locale === "fa";
  const heading = fa
    ? "گزارش‌های فنی ساختاریافته (نیازمند بررسی انسانی)"
    : "Structured technical handoffs (human review required)";
  const lines = reports.map((report, index) =>
    (index + 1) + ". [" + report.severity.toUpperCase() + "] " +
    report.title + "\n" +
    (fa ? "مؤلفه: " : "Component: ") + report.component + "\n" +
    (fa ? "زمان مشاهده: " : "Observed: ") + report.observedAt + "\n" +
    (fa ? "منبع: " : "Evidence: ") + report.evidenceSource + "\n" +
    (fa ? "گام تشخیصی بعدی: " : "Next diagnostic step: ") +
    report.nextDiagnosticStep
  );
  return heading + "\n" + lines.join("\n\n") +
    "\n\n" + (fa
      ? "این گزارش فقط برای تحویل و بررسی است؛ هیچ اقدامی برای اصلاح انجام نشده است."
      : "This is a handoff for review only; no remediation was performed.");
}
