import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTaskProviderEffectIdentity
} from "../src/agents/agent-task-effect-identity.js";

test("canonical object key order produces the same request fingerprint", async () => {
  const first = await createAgentTaskProviderEffectIdentity({
    taskId: 42,
    stage: "image",
    purpose: "cover",
    request: { prompt: "A test image", options: { width: 1024, height: 1024 } }
  });
  const second = await createAgentTaskProviderEffectIdentity({
    taskId: 42,
    stage: "image",
    purpose: "cover",
    request: { options: { height: 1024, width: 1024 }, prompt: "A test image" }
  });

  assert.equal(first.operationKey, second.operationKey);
  assert.equal(first.requestFingerprint, second.requestFingerprint);
  assert.match(first.requestFingerprint, /^[a-f0-9]{64}$/);
});

test("logical operation keys are stable across retries and isolated by task, stage, and purpose", async () => {
  const base = {
    stage: "render",
    purpose: "thumbnail",
    request: { prompt: "same request" }
  };
  const first = await createAgentTaskProviderEffectIdentity({ ...base, taskId: 7 });
  const retry = await createAgentTaskProviderEffectIdentity({ ...base, taskId: 7 });
  const otherTask = await createAgentTaskProviderEffectIdentity({ ...base, taskId: 8 });
  const otherPurpose = await createAgentTaskProviderEffectIdentity({
    ...base, taskId: 7, purpose: "preview"
  });

  assert.equal(first.operationKey, retry.operationKey);
  assert.notEqual(first.operationKey, otherTask.operationKey);
  assert.notEqual(first.operationKey, otherPurpose.operationKey);
});

test("request fingerprints preserve array order and distinguish JSON value types", async () => {
  const identity = request => createAgentTaskProviderEffectIdentity({
    taskId: 1, stage: "stage", purpose: "purpose", request
  });
  assert.notEqual(
    (await identity({ values: [1, 2] })).requestFingerprint,
    (await identity({ values: [2, 1] })).requestFingerprint
  );
  assert.notEqual(
    (await identity({ value: 1 })).requestFingerprint,
    (await identity({ value: "1" })).requestFingerprint
  );
});

test("normalizes negative zero and rejects non-finite numbers", async () => {
  const identity = request => createAgentTaskProviderEffectIdentity({
    taskId: 1, stage: "stage", purpose: "purpose", request
  });
  assert.equal(
    (await identity({ value: -0 })).requestFingerprint,
    (await identity({ value: 0 })).requestFingerprint
  );
  await assert.rejects(() => identity({ value: Number.NaN }), /finite/);
  await assert.rejects(() => identity({ value: Infinity }), /finite/);
});

test("rejects non-JSON values, cycles, sparse arrays, accessors, and unsafe keys", async () => {
  const identity = request => createAgentTaskProviderEffectIdentity({
    taskId: 1, stage: "stage", purpose: "purpose", request
  });
  const circular = {};
  circular.self = circular;
  const sparse = [];
  sparse.length = 1;
  const accessor = {};
  Object.defineProperty(accessor, "value", { enumerable: true, get() { return "unsafe"; } });
  const unsafe = JSON.parse('{"constructor":{"prototype":{}}}');

  await assert.rejects(() => identity({ value: undefined }), /JSON-compatible/);
  await assert.rejects(() => identity({ value: 1n }), /JSON-compatible/);
  await assert.rejects(() => identity(circular), /circular/);
  await assert.rejects(() => identity(sparse), /sparse/);
  await assert.rejects(() => identity(accessor), /data properties/);
  await assert.rejects(() => identity(unsafe), /forbidden/);
  await assert.rejects(() => identity(new Date()), /plain objects/);
});

test("validates logical identity and requires Web Crypto", async () => {
  await assert.rejects(() => createAgentTaskProviderEffectIdentity({
    taskId: 0, stage: "stage", purpose: "purpose", request: {}
  }), /taskId/);
  await assert.rejects(() => createAgentTaskProviderEffectIdentity({
    taskId: 1, stage: " ", purpose: "purpose", request: {}
  }), /stage/);
  await assert.rejects(() => createAgentTaskProviderEffectIdentity({
    taskId: 1, stage: "stage", purpose: "purpose", request: {},
    cryptoProvider: null
  }), /Web Crypto/);
});
