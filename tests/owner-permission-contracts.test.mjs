import test from "node:test";
import assert from "node:assert/strict";

import {
  OWNER_COMPANION_PERMISSION_DEFINITIONS,
  createDefaultOwnerCompanionPermissionSet,
  normalizeOwnerCompanionPermissionSet,
  resolveOwnerCompanionPermission
} from "../src/companion/owner-permission-contracts.js";

test("all Owner Companion write permissions default to disabled", () => {
  const permissionSet = createDefaultOwnerCompanionPermissionSet();

  assert.equal(permissionSet.schemaVersion, "1.0.0");
  assert.ok(
    Object.values(permissionSet.grants).every(value => value === false)
  );
  assert.equal(
    Object.keys(permissionSet.grants).length,
    OWNER_COMPANION_PERMISSION_DEFINITIONS.length
  );
});

test("normalization fills omitted grants with false", () => {
  const permissionSet = normalizeOwnerCompanionPermissionSet({
    grants: { project_metadata_write: true }
  });

  assert.equal(permissionSet.grants.project_metadata_write, true);
  assert.equal(permissionSet.grants.content_draft_write, false);
  assert.equal(permissionSet.grants.production_change, false);
});

test("normalization rejects unknown permission keys", () => {
  assert.throws(
    () => normalizeOwnerCompanionPermissionSet({
      grants: { unrestricted_admin_access: true }
    }),
    /Unknown Owner Companion permission/
  );
});

test("normalization rejects non-boolean grants", () => {
  assert.throws(
    () => normalizeOwnerCompanionPermissionSet({
      grants: { project_metadata_write: "true" }
    }),
    /must be a boolean/
  );
});

test("a granted low-risk permission can be used without per-action approval", () => {
  const result = resolveOwnerCompanionPermission({
    permissionSet: {
      grants: { project_metadata_write: true }
    },
    capability: "project_metadata_write"
  });

  assert.equal(result.granted, true);
  assert.equal(result.requiresApproval, false);
  assert.equal(result.executableWithoutApproval, true);
  assert.equal(result.reason, "permission_granted");
});

test("enabling a high-risk permission never bypasses per-action approval", () => {
  const result = resolveOwnerCompanionPermission({
    permissionSet: {
      grants: { publishing_execute: true }
    },
    capability: "publishing_execute"
  });

  assert.equal(result.granted, true);
  assert.equal(result.requiresApproval, true);
  assert.equal(result.executableWithoutApproval, false);
  assert.equal(result.reason, "explicit_action_approval_required");
});

test("missing grants deny access", () => {
  const result = resolveOwnerCompanionPermission({
    permissionSet: createDefaultOwnerCompanionPermissionSet(),
    capability: "agent_configuration_write"
  });

  assert.equal(result.granted, false);
  assert.equal(result.executableWithoutApproval, false);
  assert.equal(result.reason, "permission_not_granted");
});

test("unknown capabilities fail closed", () => {
  const result = resolveOwnerCompanionPermission({
    permissionSet: createDefaultOwnerCompanionPermissionSet(),
    capability: "delete_everything"
  });

  assert.equal(result.granted, false);
  assert.equal(result.requiresApproval, true);
  assert.equal(result.executableWithoutApproval, false);
  assert.equal(result.reason, "unknown_capability");
});

test("invalid permission sets fail closed", () => {
  const result = resolveOwnerCompanionPermission({
    permissionSet: null,
    capability: "project_metadata_write"
  });

  assert.equal(result.granted, false);
  assert.equal(result.executableWithoutApproval, false);
  assert.equal(result.reason, "invalid_permission_set");
});

console.log("Owner Companion permission contract tests passed.");
