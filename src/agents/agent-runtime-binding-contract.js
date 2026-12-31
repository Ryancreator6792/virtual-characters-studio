import { getAgent } from "./agent-registry.js";
import { getVcsAgentOrganizationalRoleId } from "./agent-organizational-role-contracts.js";
import {
  resolveVcsAgentIdentity,
  validateVcsAgentIdentityRegistry
} from "./agent-identity-registry-contract.js";
import { isVcsVerifiedAgentPrincipal } from "./agent-principal-assertion.js";

const AGENT_ID_PATTERN = /^vcs-agent-[a-z0-9][a-z0-9-]{0,79}$/;
const RUNTIME_ID_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;

function denied(reason) {
  return Object.freeze({ ok: false, reason });
}

function validText(value, maxLength = 128) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= maxLength && value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

/**
 * Validates explicit stable-identity to runtime-agent bindings.
 * No role/name inference is permitted: every mapping must be recorded.
 */
export function validateVcsAgentRuntimeBindings({
  identityRegistryReadback,
  bindingReadback
} = {}) {
  if (!identityRegistryReadback ||
      identityRegistryReadback.integrity?.verified !== true ||
      identityRegistryReadback.integrity?.readOnly !== true ||
      !Array.isArray(identityRegistryReadback.records)) {
    return denied("verified_read_only_identity_registry_required");
  }
  if (!bindingReadback || bindingReadback.integrity?.verified !== true ||
      bindingReadback.integrity?.readOnly !== true ||
      !Array.isArray(bindingReadback.records)) {
    return denied("verified_read_only_runtime_binding_snapshot_required");
  }

  const identityRegistry = validateVcsAgentIdentityRegistry({
    records: identityRegistryReadback.records
  });
  if (!identityRegistry.ok) return denied(identityRegistry.reason);

  const identities = new Map(identityRegistry.records.map(record => [record.agentId, record]));
  const stableIds = new Set();
  const runtimeIds = new Set();
  const bindings = [];

  for (const record of bindingReadback.records) {
    if (!record || !validText(record.agentId, 96) ||
        !AGENT_ID_PATTERN.test(record.agentId) ||
        !validText(record.runtimeAgentId, 64) ||
        !RUNTIME_ID_PATTERN.test(record.runtimeAgentId) ||
        !validText(record.roleId, 96) ||
        !Number.isSafeInteger(record.identityRoleBindingVersion) ||
        record.identityRoleBindingVersion < 1 ||
        !validText(record.status, 16) ||
        !["active", "disabled", "retired"].includes(record.status) ||
        !validText(record.createdAt, 40) ||
        !Number.isFinite(Date.parse(record.createdAt))) {
      return denied("agent_runtime_binding_record_invalid");
    }
    if (stableIds.has(record.agentId)) return denied("agent_runtime_binding_stable_id_duplicate");
    if (runtimeIds.has(record.runtimeAgentId)) return denied("agent_runtime_binding_runtime_id_duplicate");
    stableIds.add(record.agentId);
    runtimeIds.add(record.runtimeAgentId);

    const identity = identities.get(record.agentId);
    if (!identity) return denied("agent_runtime_binding_identity_unknown");
    if (identity.roleId !== record.roleId ||
        identity.roleBindingVersion !== record.identityRoleBindingVersion) {
      return denied("agent_runtime_binding_identity_role_version_mismatch");
    }
    const expectedRoleId = getVcsAgentOrganizationalRoleId(record.runtimeAgentId);
    if (!expectedRoleId || expectedRoleId !== record.roleId) {
      return denied("agent_runtime_binding_role_contract_mismatch");
    }
    const runtimeAgent = getAgent(record.runtimeAgentId);
    if (!runtimeAgent) return denied("agent_runtime_binding_runtime_agent_unknown");
    if (record.status === "active" && !runtimeAgent.enabled) {
      return denied("agent_runtime_binding_runtime_agent_disabled");
    }

    bindings.push(Object.freeze({
      agentId: record.agentId,
      runtimeAgentId: record.runtimeAgentId,
      roleId: record.roleId,
      identityRoleBindingVersion: record.identityRoleBindingVersion,
      status: record.status,
      createdAt: record.createdAt
    }));
  }

  return Object.freeze({
    ok: true,
    bindings: Object.freeze(bindings),
    safety: Object.freeze({
      identityCreated: false,
      runtimeAgentCreated: false,
      credentialIssued: false,
      roleChanged: false,
      taskAssigned: false,
      taskDispatched: false,
      executionAuthorized: false
    })
  });
}

/** Resolves an authenticated stable identity to its explicitly registered runtime agent. */
export function resolveVcsAgentRuntimeBinding({
  identityRegistryReadback,
  bindingReadback,
  verifiedPrincipal
} = {}) {
  if (!isVcsVerifiedAgentPrincipal(verifiedPrincipal)) {
    return denied("verified_agent_principal_required");
  }
  const identity = resolveVcsAgentIdentity({
    records: identityRegistryReadback?.records,
    verifiedPrincipal
  });
  if (!identity.ok) return denied(identity.reason);

  const snapshot = validateVcsAgentRuntimeBindings({
    identityRegistryReadback,
    bindingReadback
  });
  if (!snapshot.ok) return snapshot;

  const binding = snapshot.bindings.find(item => item.agentId === identity.identity.agentId);
  if (!binding) return denied("agent_runtime_binding_not_registered");
  if (binding.status !== "active") return denied("agent_runtime_binding_not_active");
  if (binding.roleId !== identity.identity.roleId ||
      binding.identityRoleBindingVersion !== identity.identity.roleBindingVersion) {
    return denied("agent_runtime_binding_identity_role_version_mismatch");
  }
  return Object.freeze({
    ok: true,
    binding,
    identity: identity.identity,
    runtimeAgent: getAgent(binding.runtimeAgentId),
    safety: Object.freeze({
      stableIdentityVerified: true,
      explicitRuntimeBindingVerified: true,
      missionGranted: false,
      taskAssigned: false,
      taskDispatched: false,
      executionAuthorized: false
    })
  });
}
