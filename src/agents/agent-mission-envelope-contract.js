const AGENT_ID = /^vcs-agent-[a-z0-9-]{1,86}$/;
const SCOPE_ID = /^[a-z][a-z0-9:_-]{0,127}$/;
const TERMINAL_EVENTS = new Set(["mission_completed", "mission_revoked"]);

function validText(value, maxLength = 128) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= maxLength && value.trim() === value &&
    !/[\\u0000-\\u001f\\u007f]/.test(value);
}

function deny(reason) {
  return Object.freeze({ ok: false, reason });
}

/**
 * Validates the projected append-only mission envelope event history.
 * The result is a validated database projection, not a cryptographic signature.
 */
export function validateVcsMissionEnvelope({ envelope, events, now = Date.now() } = {}) {
  if (!envelope || !validText(envelope.mission_id) ||
      !validText(envelope.root_mission_id) ||
      !Number.isSafeInteger(envelope.expires_at) || envelope.expires_at <= 0 ||
      !validText(envelope.created_at, 40) || !Number.isFinite(Date.parse(envelope.created_at)) ||
      !validText(envelope.created_by) || !Array.isArray(events) ||
      !Number.isSafeInteger(now) || now < 0) {
    return deny("mission_envelope_record_invalid");
  }
  let status = "pending";
  const authorizedAgentIds = new Set();
  const allowedScopes = new Set();
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (!event || event.mission_id !== envelope.mission_id ||
        event.event_sequence !== index + 1 ||
        !validText(event.event_id, 36) || !validText(event.actor) ||
        !validText(event.reason_code) || !validText(event.created_at, 40) ||
        !Number.isFinite(Date.parse(event.created_at))) {
      return deny("mission_envelope_event_history_invalid");
    }
    if (index === 0 && event.event_type !== "mission_activated") {
      return deny("mission_envelope_activation_missing");
    }
    if (index > 0 && event.event_type === "mission_activated") {
      return deny("mission_envelope_duplicate_activation");
    }
    if (TERMINAL_EVENTS.has(event.event_type) && status !== "active") {
      return deny("mission_envelope_terminal_transition_invalid");
    }
    if (status !== "active" && index > 0) {
      return deny("mission_envelope_event_after_terminal");
    }
    switch (event.event_type) {
      case "mission_activated":
        if (index !== 0) return deny("mission_envelope_activation_order_invalid");
        status = "active";
        break;
      case "mission_completed":
      case "mission_revoked":
        status = event.event_type === "mission_completed" ? "completed" : "revoked";
        break;
      case "agent_authorized":
        if (typeof event.agent_id !== "string" || !AGENT_ID.test(event.agent_id) ||
            event.scope !== null || authorizedAgentIds.has(event.agent_id)) {
          return deny("mission_envelope_agent_authorization_invalid");
        }
        authorizedAgentIds.add(event.agent_id);
        break;
      case "agent_unauthorized":
        if (typeof event.agent_id !== "string" || !AGENT_ID.test(event.agent_id) ||
            event.scope !== null || !authorizedAgentIds.delete(event.agent_id)) {
          return deny("mission_envelope_agent_revocation_invalid");
        }
        break;
      case "scope_granted":
        if (typeof event.scope !== "string" || !SCOPE_ID.test(event.scope) ||
            event.agent_id !== null || allowedScopes.has(event.scope)) {
          return deny("mission_envelope_scope_grant_invalid");
        }
        allowedScopes.add(event.scope);
        break;
      case "scope_revoked":
        if (typeof event.scope !== "string" || !SCOPE_ID.test(event.scope) ||
            event.agent_id !== null || !allowedScopes.delete(event.scope)) {
          return deny("mission_envelope_scope_revocation_invalid");
        }
        break;
      default:
        return deny("mission_envelope_event_type_unknown");
    }
  }
  if (status === "pending") return deny("mission_envelope_activation_missing");
  if (authorizedAgentIds.size === 0 || allowedScopes.size === 0) {
    return deny("mission_envelope_authorization_empty");
  }
  const expiresAt = envelope.expires_at;
  if (status === "active" && expiresAt <= now) status = "expired";
  return Object.freeze({
    ok: true,
    mission: Object.freeze({
      missionId: envelope.mission_id,
      rootMissionId: envelope.root_mission_id,
      status,
      expiresAt,
      authorizedAgentIds: Object.freeze([...authorizedAgentIds].sort()),
      allowedScopes: Object.freeze([...allowedScopes].sort()),
      createdAt: envelope.created_at,
      createdBy: envelope.created_by
    })
  });
}
