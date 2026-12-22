/**
 * Owner Companion permission catalog and fail-closed policy contracts.
 *
 * Pure policy only: no authentication, storage, approvals, or tool execution.
 * A caller must obtain permission grants from a trusted server-side source.
 */

export const OWNER_COMPANION_PERMISSION_SCHEMA_VERSION = "1.0.0";

export const OWNER_COMPANION_PERMISSION_DEFINITIONS = Object.freeze([
  Object.freeze({
    key: "project_metadata_write",
    label: "Update project details",
    description: "Edit non-sensitive project names, descriptions, and metadata.",
    risk: "low",
    approval: "not_required",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "character_profile_write",
    label: "Update character profiles",
    description: "Edit character profile text and non-billing metadata.",
    risk: "low",
    approval: "not_required",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "content_draft_write",
    label: "Create and edit content drafts",
    description: "Create or revise unpublished content drafts only.",
    risk: "low",
    approval: "not_required",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "agent_task_create",
    label: "Create agent tasks",
    description: "Create bounded tasks in the queue; this does not authorize task execution.",
    risk: "medium",
    approval: "per_action",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "agent_configuration_write",
    label: "Manage agent settings",
    description: "Change agent configuration while preserving each agent's autonomy boundaries.",
    risk: "high",
    approval: "per_action",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "publishing_execute",
    label: "Publish or send content",
    description: "Publish content or send external communications.",
    risk: "critical",
    approval: "per_action",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "budget_configuration_write",
    label: "Change AI budgets",
    description: "Change spending limits, reservations, or paid-provider settings.",
    risk: "critical",
    approval: "per_action",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "security_configuration_write",
    label: "Change security and permissions",
    description: "Change access policies, secrets, roles, or permission grants.",
    risk: "critical",
    approval: "per_action",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "production_change",
    label: "Change production infrastructure",
    description: "Deploy code or change production infrastructure and runtime configuration.",
    risk: "critical",
    approval: "per_action",
    defaultEnabled: false
  }),
  Object.freeze({
    key: "customer_data_write",
    label: "Modify customer data",
    description: "Modify customer-owned data within an explicitly authorized scope.",
    risk: "critical",
    approval: "per_action",
    defaultEnabled: false
  })
]);

const DEFINITION_BY_KEY = new Map(
  OWNER_COMPANION_PERMISSION_DEFINITIONS.map(definition => [
    definition.key,
    definition
  ])
);

function isPlainObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

/**
 * Return the secure initial state. Read capabilities remain separate and are
 * not represented as write grants in this permission set.
 */
export function createDefaultOwnerCompanionPermissionSet() {
  const grants = {};

  for (const definition of OWNER_COMPANION_PERMISSION_DEFINITIONS) {
    grants[definition.key] = definition.defaultEnabled;
  }

  return Object.freeze({
    schemaVersion: OWNER_COMPANION_PERMISSION_SCHEMA_VERSION,
    grants: Object.freeze(grants)
  });
}

/**
 * Validate a persisted or proposed permission set. Unknown keys and
 * non-boolean values are rejected rather than silently granting access.
 */
export function normalizeOwnerCompanionPermissionSet(input) {
  if (!isPlainObject(input)) {
    throw new Error("Permission set must be an object.");
  }

  const source = input.grants === undefined ? input : input.grants;

  if (!isPlainObject(source)) {
    throw new Error("Permission grants must be an object.");
  }

  for (const key of Object.keys(source)) {
    if (!DEFINITION_BY_KEY.has(key)) {
      throw new Error("Unknown Owner Companion permission: " + key);
    }
    if (typeof source[key] !== "boolean") {
      throw new Error("Permission grant must be a boolean: " + key);
    }
  }

  const grants = {};
  for (const definition of OWNER_COMPANION_PERMISSION_DEFINITIONS) {
    grants[definition.key] = source[definition.key] === true;
  }

  return Object.freeze({
    schemaVersion: OWNER_COMPANION_PERMISSION_SCHEMA_VERSION,
    grants: Object.freeze(grants)
  });
}

/**
 * Resolve a single capability. Per-action approval remains mandatory even
 * when the owner has enabled the corresponding permission toggle.
 */
export function resolveOwnerCompanionPermission({
  permissionSet,
  capability
} = {}) {
  const definition = DEFINITION_BY_KEY.get(capability);

  if (!definition) {
    return Object.freeze({
      capability: typeof capability === "string" ? capability : null,
      granted: false,
      requiresApproval: true,
      executableWithoutApproval: false,
      reason: "unknown_capability"
    });
  }

  let normalized;
  try {
    normalized = normalizeOwnerCompanionPermissionSet(permissionSet);
  } catch {
    return Object.freeze({
      capability,
      granted: false,
      requiresApproval: definition.approval === "per_action",
      executableWithoutApproval: false,
      reason: "invalid_permission_set"
    });
  }

  const granted = normalized.grants[capability] === true;
  const requiresApproval = definition.approval === "per_action";

  return Object.freeze({
    capability,
    granted,
    requiresApproval,
    executableWithoutApproval: granted && !requiresApproval,
    reason: !granted
      ? "permission_not_granted"
      : requiresApproval
        ? "explicit_action_approval_required"
        : "permission_granted"
  });
}
