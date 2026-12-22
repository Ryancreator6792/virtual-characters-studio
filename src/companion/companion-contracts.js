import { resolveAiLanguagePreference } from "../i18n/ai-language-policy.js";
import { AI_SUPPORTED_LOCALES } from "../i18n/ai-language-policy.js";

/**
 * VCS AI Companion — Phase A contracts.
 *
 * Pure validation and normalization only. This module does not authenticate
 * principals, create sessions, access storage, call AI, or execute tools.
 * Callers MUST pass a principal produced by a trusted server-side
 * authentication layer; never construct one from request-body fields.
 */

export const COMPANION_SUPPORTED_LOCALES = AI_SUPPORTED_LOCALES;

const OWNER_READ_CAPABILITIES = Object.freeze([
  "read_platform_health",
  "read_agent_registry",
  "read_task_queue_summary",
  "read_ai_budget_summary",
  "read_incident_findings",
  "prepare_incident_handoff"
]);

const CUSTOMER_READ_CAPABILITIES = Object.freeze([
  "read_product_guidance",
  "read_own_workflow"
]);

const SEVERITIES = Object.freeze(["info", "warning", "critical"]);
const VERIFICATION_STATES = Object.freeze([
  "verified",
  "unverified",
  "source_unavailable"
]);

function cleanText(value, maxLength, fieldName) {
  if (typeof value !== "string") {
    throw new Error(fieldName + " must be a string.");
  }

  const normalized = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();

  if (!normalized) {
    throw new Error(fieldName + " is required.");
  }

  return normalized.slice(0, maxLength);
}

/**
 * Build a scoped Companion context from a trusted, server-verified principal.
 * This is a contract validator, NOT an authentication mechanism.
 */
export function createCompanionSessionContext({
  principal,
  mode,
  locale,
  consent = {}
} = {}) {
  if (!principal || typeof principal !== "object" || Array.isArray(principal)) {
    throw new Error("A verified principal is required.");
  }

  if (principal.authenticated !== true) {
    throw new Error("The principal is not authenticated.");
  }

  if (principal.type !== "owner" && principal.type !== "customer") {
    throw new Error("Unsupported principal type.");
  }

  if (mode !== principal.type) {
    throw new Error("Companion mode does not match the verified principal.");
  }

  const principalId = cleanText(principal.id, 160, "Principal id");
  const languageScope = principal.type === "owner"
    ? "owner_companion"
    : "customer_companion";
  const selectedLocale = resolveAiLanguagePreference({
    scope: languageScope,
    locale: locale || principal.locale
  }).locale;

  const voiceInputConsent = consent.voiceInput === true;
  const voiceOutputConsent = consent.voiceOutput === true;

  return Object.freeze({
    schemaVersion: "1.0.0",
    mode: principal.type,
    principalId,
    locale: selectedLocale,
    scope: principal.type === "owner"
      ? "owner_operations"
      : "customer_self",
    capabilities: Object.freeze([
      ...(principal.type === "owner"
        ? OWNER_READ_CAPABILITIES
        : CUSTOMER_READ_CAPABILITIES)
    ]),
    permissions: Object.freeze({
      readOnly: true,
      databaseWrites: false,
      taskExecution: false,
      aiCalls: false,
      paidServices: false,
      budgetChanges: false,
      externalCommunications: false,
      microphoneAccess: voiceInputConsent,
      audioPlayback: voiceOutputConsent,
      audioRetention: false
    }),
    consent: Object.freeze({
      voiceInput: voiceInputConsent,
      voiceOutput: voiceOutputConsent,
      audioRetention: false
    })
  });
}

function normalizeStringList(value, fieldName, maxItems = 20) {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new Error(fieldName + " must be an array with at most " + maxItems + " items.");
  }

  return value.map((item, index) =>
    cleanText(item, 500, fieldName + "[" + index + "]")
  );
}

function redactSensitiveText(value) {
  return value
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+=*/gi, "$1[REDACTED]")
    .replace(/((?:api[_-]?key|access[_-]?token|admin[_-]?api[_-]?token|password|secret)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]");
}

/**
 * Normalize a technical handoff report. Preserve useful error text while
 * redacting common credential patterns and bounding every field.
 */
export function createCompanionIncidentReport(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Incident report must be an object.");
  }

  const severity = SEVERITIES.includes(input.severity)
    ? input.severity
    : "warning";

  const verificationStatus = VERIFICATION_STATES.includes(
    input.verificationStatus
  )
    ? input.verificationStatus
    : "unverified";

  const observedAt = cleanText(
    input.observedAt,
    40,
    "Observed timestamp"
  );

  if (!Number.isFinite(Date.parse(observedAt))) {
    throw new Error("Observed timestamp must be a valid date.");
  }

  const lastObservedAt = input.lastObservedAt == null
    ? null
    : cleanText(input.lastObservedAt, 40, "Last observed timestamp");

  if (lastObservedAt && !Number.isFinite(Date.parse(lastObservedAt))) {
    throw new Error("Last observed timestamp must be a valid date.");
  }

  const errorExcerpt = input.errorExcerpt == null
    ? null
    : redactSensitiveText(
        cleanText(input.errorExcerpt, 2000, "Error excerpt")
      );

  return Object.freeze({
    schemaVersion: "1.0.0",
    title: cleanText(input.title, 200, "Incident title"),
    severity,
    component: cleanText(input.component, 160, "Affected component"),
    route: input.route == null
      ? null
      : cleanText(input.route, 300, "Affected route"),
    taskId: input.taskId == null
      ? null
      : cleanText(String(input.taskId), 120, "Task id"),
    observedAt,
    lastObservedAt,
    errorExcerpt,
    evidenceSource: cleanText(input.evidenceSource, 300, "Evidence source"),
    verificationStatus,
    impact: cleanText(input.impact, 1000, "Impact"),
    checksCompleted: Object.freeze(
      normalizeStringList(input.checksCompleted || [], "Checks completed")
    ),
    nextDiagnosticStep: cleanText(
      input.nextDiagnosticStep,
      1000,
      "Next diagnostic step"
    ),
    actionsNotTaken: Object.freeze(
      normalizeStringList(input.actionsNotTaken || [], "Actions not taken")
    ),
    actionsTaken: Object.freeze([])
  });
}
