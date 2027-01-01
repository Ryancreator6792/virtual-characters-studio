import { isVcsVerifiedAgentPrincipal } from "./agent-principal-assertion.js";

const ID_PATTERN = /^vcs-agent-[a-z0-9][a-z0-9-]{0,79}$/;
const ROLE_PATTERN = /^[a-z][a-z0-9_]{1,95}$/;
const SCOPE_PATTERN = /^[a-z][a-z0-9:_-]{0,127}$/;
const STATUSES = new Set(["active", "disabled", "revoked", "retired"]);

function denied(reason) {
  return Object.freeze({ ok: false, reason });
}

function validText(value, maxLength = 128) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function validTimestamp(value) {
  return validText(value, 40) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function normalizeRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  if (!validText(record.agentId, 96) || !ID_PATTERN.test(record.agentId)) return null;
  if (!validText(record.roleId, 96) || !ROLE_PATTERN.test(record.roleId)) return null;
  if (!STATUSES.has(record.status)) return null;
  if (!validTimestamp(record.createdAt)) return null;
  if (!Number.isSafeInteger(record.roleBindingVersion) || record.roleBindingVersion < 1) {
    return null;
  }
  if (!Array.isArray(record.credentialKeyIds) ||
      record.credentialKeyIds.some(id => !validText(id, 128)) ||
      new Set(record.credentialKeyIds).size !== record.credentialKeyIds.length) {
    return null;
  }
  if (!Array.isArray(record.scopes) ||
      record.scopes.some(scope => !validText(scope, 128) || !SCOPE_PATTERN.test(scope)) ||
      new Set(record.scopes).size !== record.scopes.length) {
    return null;
  }
  if (record.status === "active" && record.credentialKeyIds.length === 0) return null;
  if (record.status === "retired" && record.retiredAt !== undefined &&
      record.retiredAt !== null && !validTimestamp(record.retiredAt)) return null;
  if (record.status !== "retired" &&
      record.retiredAt !== undefined && record.retiredAt !== null) return null;

  return Object.freeze({
    agentId: record.agentId,
    roleId: record.roleId,
    status: record.status,
    createdAt: record.createdAt,
    retiredAt: record.retiredAt ?? null,
    roleBindingVersion: record.roleBindingVersion,
    credentialKeyIds: Object.freeze([...record.credentialKeyIds]),
    scopes: Object.freeze([...record.scopes])
  });
}

/**
 * Validates a trusted registry snapshot.
 *
 * Agent IDs are permanent and must remain present after retirement. This
 * function rejects duplicate IDs and credential-key references, but it does
 * not persist records, rotate credentials, change roles, or authorize work.
 */
export function validateVcsAgentIdentityRegistry({ records } = {}) {
  if (!Array.isArray(records)) return denied("agent_identity_registry_records_required");

  const normalized = [];
  const agentIds = new Set();
  const credentialOwners = new Map();

  for (const record of records) {
    const entry = normalizeRecord(record);
    if (!entry) return denied("agent_identity_registry_record_invalid");
    if (agentIds.has(entry.agentId)) {
      return denied("agent_identity_registry_id_duplicate");
    }
    agentIds.add(entry.agentId);

    for (const keyId of entry.credentialKeyIds) {
      const owner = credentialOwners.get(keyId);
      if (owner && owner !== entry.agentId) {
        return denied("agent_identity_credential_key_reused");
      }
      credentialOwners.set(keyId, entry.agentId);
    }
    normalized.push(entry);
  }

  return Object.freeze({
    ok: true,
    records: Object.freeze(normalized),
    safety: Object.freeze({
      persisted: false,
      credentialIssued: false,
      roleChanged: false,
      delegationGranted: false,
      taskAssigned: false,
      executionAuthorized: false
    })
  });
}

/**
 * Resolves a cryptographically verified principal against a trusted registry
 * snapshot. Identity is separate from role delegation and task authorization.
 */
export function resolveVcsAgentIdentity({ records, verifiedPrincipal } = {}) {
  const registry = validateVcsAgentIdentityRegistry({ records });
  if (!registry.ok) return denied(registry.reason);
  if (!isVcsVerifiedAgentPrincipal(verifiedPrincipal) ||
      verifiedPrincipal.authenticated !== true ||
      verifiedPrincipal.type !== "agent" ||
      !validText(verifiedPrincipal.id, 96) ||
      !validText(verifiedPrincipal.roleId, 96)) {
    return denied("verified_agent_principal_required");
  }

  const record = registry.records.find(item => item.agentId === verifiedPrincipal.id);
  if (!record) return denied("agent_identity_unknown");
  if (record.status !== "active") {
    return denied("agent_identity_not_active");
  }
  if (record.roleId !== verifiedPrincipal.roleId) {
    return denied("agent_identity_role_mismatch");
  }

  return Object.freeze({
    ok: true,
    identity: Object.freeze({
      agentId: record.agentId,
      roleId: record.roleId,
      roleBindingVersion: record.roleBindingVersion,
      scopes: record.scopes
    }),
    safety: Object.freeze({
      identityVerified: true,
      delegationGranted: false,
      taskAssigned: false,
      executionAuthorized: false
    })
  });
}
