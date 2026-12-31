import { validateVcsAgentIdentityRegistry } from "./agent-identity-registry-contract.js";

function requiredDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 database is required.");
  }
}

function rows(result, label) {
  if (!result || !Array.isArray(result.results)) {
    throw new Error("Stored " + label + " readback is invalid.");
  }
  return result.results;
}

function requiredRowText(value, label, maxLength = 128) {
  if (typeof value !== "string" || !value || value.length > maxLength ||
      value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("Stored agent identity " + label + " is invalid.");
  }
  return value;
}

function projectIdentity(identity, credentialRows, eventRows) {
  const agentId = requiredRowText(identity.agent_id, "id", 96);
  requiredRowText(identity.created_by, "creator");
  let roleId = requiredRowText(identity.initial_role_id, "initial role", 96);
  let roleBindingVersion = 1;
  let status = "active";
  const revokedKeys = new Set();
  const credentialKeyIds = credentialRows.map(row => {
    if (row.agent_id !== agentId) throw new Error("Credential ownership mismatch.");
    if (row.algorithm !== "RS256" || typeof row.public_key_fingerprint !== "string" ||
        !/^[0-9a-f]{64}$/.test(row.public_key_fingerprint)) {
      throw new Error("Stored credential public-key metadata is invalid.");
    }
    return requiredRowText(row.credential_key_id, "credential key ID", 128);
  });
  const scopes = new Set();
  let expectedSequence = 1;

  for (const event of eventRows) {
    if (event.agent_id !== agentId || event.event_sequence !== expectedSequence) {
      throw new Error("Stored agent identity event sequence is invalid.");
    }
    expectedSequence += 1;
    requiredRowText(event.actor, "event actor");
    requiredRowText(event.reason_code, "event reason");

    switch (event.event_type) {
      case "role_bound":
        if (typeof event.role_binding_version !== "number" ||
            event.role_binding_version !== roleBindingVersion + 1) {
          throw new Error("Stored agent role binding history is invalid.");
        }
        roleId = requiredRowText(event.role_id, "role", 96);
        roleBindingVersion = event.role_binding_version;
        break;
      case "status_changed":
        if (!["active", "disabled", "revoked", "retired"].includes(event.status) ||
            status === "retired" || status === "revoked" || status === event.status) {
          throw new Error("Stored agent lifecycle transition is invalid.");
        }
        status = event.status;
        break;
      case "credential_key_revoked": {
        const keyId = requiredRowText(event.credential_key_id, "revoked credential key", 128);
        if (!credentialKeyIds.includes(keyId)) {
          throw new Error("Revoked credential does not belong to agent identity.");
        }
        if (revokedKeys.has(keyId)) {
          throw new Error("Credential key was revoked more than once.");
        }
        revokedKeys.add(keyId);
        break;
      }
      case "scope_granted": {
        const scope = requiredRowText(event.scope, "scope");
        if (scopes.has(scope)) throw new Error("Agent scope was granted more than once.");
        scopes.add(scope);
        break;
      }
      case "scope_revoked": {
        const scope = requiredRowText(event.scope, "revoked scope");
        if (!scopes.delete(scope)) throw new Error("Agent scope revocation has no matching grant.");
        break;
      }
      default:
        throw new Error("Stored agent identity event type is unsupported.");
    }
  }

  const activeCredentialKeyIds = credentialKeyIds.filter(keyId => !revokedKeys.has(keyId));
  return {
    agentId, roleId, status,
    createdAt: requiredRowText(identity.created_at, "creation timestamp", 40),
    ...(status === "retired" ? { retiredAt: requiredRowText(
      [...eventRows].reverse().find(event =>
        event.event_type === "status_changed" && event.status === "retired")?.created_at,
      "retirement timestamp", 40
    ) } : {}),
    roleBindingVersion,
    credentialKeyIds: activeCredentialKeyIds,
    scopes: [...scopes].sort()
  };
}

export async function readVcsAgentIdentityRegistrySnapshot({ db } = {}) {
  requiredDatabase(db);
  const identityResult = await db.prepare(`
    SELECT agent_id, initial_role_id, created_at, created_by
    FROM agent_identity_registry ORDER BY agent_id ASC
  `).all();
  const credentialResult = await db.prepare(`
    SELECT credential_key_id, agent_id, algorithm, public_key_fingerprint
    FROM agent_identity_credentials ORDER BY agent_id ASC, credential_key_id ASC
  `).all();
  const eventResult = await db.prepare(`
    SELECT agent_id, event_sequence, event_type, role_id, role_binding_version,
      status, credential_key_id, scope, actor, reason_code, created_at
    FROM agent_identity_events ORDER BY agent_id ASC, event_sequence ASC
  `).all();

  const identities = rows(identityResult, "identity registry");
  const credentials = rows(credentialResult, "identity credential");
  const events = rows(eventResult, "identity event");
  const knownIds = new Set(identities.map(row => row.agent_id));
  if (credentials.some(row => !knownIds.has(row.agent_id)) ||
      events.some(row => !knownIds.has(row.agent_id))) {
    throw new Error("Stored agent identity references an unknown identity.");
  }

  const records = identities.map(identity => {
    const id = identity.agent_id;
    const recordCredentials = credentials.filter(row => row.agent_id === id);
    const recordEvents = events.filter(row => row.agent_id === id);
    return projectIdentity(identity, recordCredentials, recordEvents);
  });

  const registry = validateVcsAgentIdentityRegistry({ records });
  if (!registry.ok) throw new Error("Stored agent identity registry is invalid: " + registry.reason);
  return Object.freeze({
    records: registry.records,
    integrity: Object.freeze({ verified: true, readOnly: true }),
    safety: Object.freeze({
      persisted: true,
      mutated: false,
      credentialsIssued: false,
      tasksAssigned: false,
      executionAuthorized: false
    })
  });
}
