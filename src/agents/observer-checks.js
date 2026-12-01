
import { createObserverReport } from "./observer-report.js";

export async function runObserverChecks({ env } = {}) {
  const generatedAt = new Date().toISOString();
  const checks = [];
  const findings = [];

  // Check 1: Confirms that the observer handler is executing.
  // This is not an independent external uptime probe.
  checks.push({
    name: "Worker runtime",
    status: "healthy",
    checkedAt: generatedAt
  });

  // Check 2: D1 database connectivity (read-only).
  let databaseHealthy = false;

  try {
    if (
      env?.DB &&
      typeof env.DB.prepare === "function"
    ) {
      const result = await env.DB
        .prepare("SELECT 1 AS ok")
        .first();

      databaseHealthy = Number(result?.ok) === 1;
    }
  } catch {
    databaseHealthy = false;
  }

  checks.push({
    name: "D1 database connectivity",
    status: databaseHealthy ? "healthy" : "unhealthy",
    checkedAt: generatedAt
  });

  if (!databaseHealthy) {
    findings.push({
      severity: "critical",
      source: "database",
      title: "Database connectivity check failed",
      description:
        "The observer could not confirm a successful read-only D1 query.",
      detectedAt: generatedAt
    });
  }

  // Check 3: Cloudflare AI binding availability.
  // Binding presence only; no AI model invocation.
  const aiAvailable = Boolean(
    env?.AI &&
    typeof env.AI.run === "function"
  );

  checks.push({
    name: "Cloudflare AI binding",
    status: aiAvailable ? "healthy" : "degraded",
    checkedAt: generatedAt
  });

  if (!aiAvailable) {
    findings.push({
      severity: "warning",
      source: "cloudflare_ai",
      title: "AI binding is unavailable",
      description:
        "The Cloudflare AI binding is missing or does not expose the expected run method.",
      detectedAt: generatedAt
    });
  }

  let systemStatus = "healthy";

  if (!databaseHealthy) {
    systemStatus = "unhealthy";
  } else if (!aiAvailable) {
    systemStatus = "degraded";
  }

  return createObserverReport({
    systemStatus,
    generatedAt,
    checks,
    findings
  });
}
