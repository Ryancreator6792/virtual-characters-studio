import test from "node:test";
import assert from "node:assert/strict";
import { readVcsAgentIdentityRegistrySnapshot } from "../src/agents/agent-identity-registry-store.js";

const identity = {
  agent_id: "vcs-agent-0001",
  initial_role_id: "debugging_agent",
  created_at: "2026-12-31T10:00:00Z",
  created_by: "central_intelligence"
};
const credential = {
  credential_key_id: "key-debugger-01",
  agent_id: "vcs-agent-0001",
  algorithm: "RS256",
  public_key_fingerprint: "a".repeat(64),
  registered_at: "2026-12-31T10:00:30Z",
  registered_by: "central_intelligence"
};
const event = (event_sequence, event_type, extra = {}) => ({
  agent_id: "vcs-agent-0001",
  event_sequence,
  event_type,
  actor: "central_intelligence",
  reason_code: "registry_test",
  created_at: "2026-12-31T10:01:00Z",
  ...extra
});

function fakeDb({ identities = [identity], credentials = [credential], events = [] } = {}) {
  const results = [identities, credentials, events];
  let index = 0;
  return {
    prepare() {
      const current = results[index++];
      return { async all() { return { results: current }; } };
    }
  };
}

test("reads a durable registry snapshot with initial identity and credential", async () => {
  const result = await readVcsAgentIdentityRegistrySnapshot({ db: fakeDb() });
  assert.equal(result.integrity.verified, true);
  assert.equal(result.integrity.readOnly, true);
  assert.equal(result.records[0].agentId, "vcs-agent-0001");
  assert.equal(result.records[0].roleId, "debugging_agent");
  assert.equal(result.records[0].status, "active");
  assert.deepEqual(result.records[0].credentialKeyIds, ["key-debugger-01"]);
  assert.deepEqual(result.records[0].scopes, []);
  assert.equal(result.safety.executionAuthorized, false);
});

test("projects role, scope and lifecycle events in sequence", async () => {
  const result = await readVcsAgentIdentityRegistrySnapshot({
    db: fakeDb({
      events: [
        event(1, "role_bound", {
          role_id: "specialist_fixer_agent", role_binding_version: 2
        }),
        event(2, "scope_granted", { scope: "task:fix" }),
        event(3, "status_changed", { status: "disabled" })
      ]
    })
  });
  assert.equal(result.records[0].roleId, "specialist_fixer_agent");
  assert.equal(result.records[0].roleBindingVersion, 2);
  assert.equal(result.records[0].status, "disabled");
  assert.deepEqual(result.records[0].scopes, ["task:fix"]);
});

test("credential revocation removes a key from the active snapshot", async () => {
  const result = await readVcsAgentIdentityRegistrySnapshot({
    db: fakeDb({
      events: [
        event(1, "credential_key_revoked", {
          credential_key_id: "key-debugger-01"
        }),
        event(2, "status_changed", { status: "disabled" })
      ]
    })
  });
  assert.deepEqual(result.records[0].credentialKeyIds, []);
  assert.equal(result.records[0].status, "disabled");
});

test("rejects non-contiguous event history", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [event(2, "scope_granted", { scope: "task:fix" })] })
    }),
    /event sequence is invalid/
  );
});

test("rejects unknown credential revocation and invalid scope history", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [event(1, "credential_key_revoked", {
        credential_key_id: "not-owned"
      })] })
    }),
    /does not belong/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [event(1, "scope_revoked", { scope: "task:fix" })] })
    }),
    /no matching grant/
  );
});

test("rejects role version jumps and terminal identity reactivation", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [event(1, "role_bound", {
        role_id: "qa_test_agent", role_binding_version: 3
      })] })
    }),
    /role binding history is invalid/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [
        event(1, "status_changed", { status: "retired" }),
        event(2, "status_changed", { status: "active" })
      ] })
    }),
    /follows a terminal lifecycle state/
  );
});

test("rejects malformed storage and unknown references", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({ db: null }),
    /D1 database is required/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ credentials: [{ ...credential, agent_id: "vcs-agent-9999" }] })
    }),
    /unknown identity/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ credentials: [{ ...credential, public_key_fingerprint: "invalid" }] })
    }),
    /public-key metadata is invalid/
  );
});

test("rejects malformed historical role and scope events even when later reversed", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [
        event(1, "role_bound", { role_id: "Invalid_Role", role_binding_version: 2 }),
        event(2, "role_bound", { role_id: "specialist_fixer_agent", role_binding_version: 3 })
      ] })
    }),
    /identity role is invalid/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [
        event(1, "scope_granted", { scope: "task:fix/unsafe" }),
        event(2, "scope_revoked", { scope: "task:fix/unsafe" })
      ] })
    }),
    /identity scope is invalid/
  );
});

test("rejects malformed initial role and event timestamps during historical replay", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({
        identities: [{ ...identity, initial_role_id: "Invalid_Role" }],
        events: [event(1, "role_bound", {
          role_id: "specialist_fixer_agent", role_binding_version: 2
        })]
      })
    }),
    /initial role is invalid/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ events: [event(1, "scope_granted", {
        scope: "task:fix", created_at: "not-a-timestamp"
      })] })
    }),
    /event timestamp is invalid/
  );
});

test("rejects every event type after a terminal lifecycle state", async () => {
  for (const terminalStatus of ["revoked", "retired"]) {
    for (const laterEvent of [
      event(2, "role_bound", {
        role_id: "specialist_fixer_agent", role_binding_version: 2
      }),
      event(2, "scope_granted", { scope: "task:fix" }),
      event(2, "credential_key_revoked", {
        credential_key_id: "key-debugger-01"
      })
    ]) {
      await assert.rejects(
        readVcsAgentIdentityRegistrySnapshot({
          db: fakeDb({ events: [
            event(1, "status_changed", { status: terminalStatus }),
            laterEvent
          ] })
        }),
        /event follows a terminal lifecycle state/
      );
    }
  }
});

console.log("Durable agent identity registry snapshot tests passed.");

test("rejects impossible calendar and clock values in event timestamps", async () => {
  for (const createdAt of [
    "2027-02-30T10:01:00Z",
    "2027-04-31T10:01:00Z",
    "2027-13-01T10:01:00Z",
    "2027-01-01T25:01:00Z",
    "2027-01-01T10:61:00Z"
  ]) {
    await assert.rejects(
      readVcsAgentIdentityRegistrySnapshot({
        db: fakeDb({ events: [event(1, "scope_granted", {
          scope: "task:fix", created_at: createdAt
        })] })
      }),
      /event timestamp is invalid/
    );
  }
  const valid = await readVcsAgentIdentityRegistrySnapshot({
    db: fakeDb({ events: [
      event(1, "scope_granted", {
        scope: "task:fix", created_at: "2028-02-29T10:01:00.12Z"
      })
    ] })
  });
  assert.deepEqual(valid.records[0].scopes, ["task:fix"]);
});

test("rejects invalid credential registration provenance during readback", async () => {
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ credentials: [{ ...credential, registered_at: "2027-02-30T10:00:00Z" }] })
    }),
    /credential registration timestamp is invalid/
  );
  await assert.rejects(
    readVcsAgentIdentityRegistrySnapshot({
      db: fakeDb({ credentials: [{ ...credential, registered_by: " " }] })
    }),
    /credential registrar is invalid/
  );
});
