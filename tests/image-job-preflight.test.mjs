import test from "node:test";
import assert from "node:assert/strict";

import {
  inspectImageJobReadiness
} from "../src/ai/image-job-preflight.js";

function validJob(overrides = {}) {
  return {
    id: 7,
    characterId: 1,
    providerId: "cloudflare_flux",
    status: "queued",
    prompt: "A detailed cinematic portrait of an original fantasy character.",
    ...overrides
  };
}

function validEnv(overrides = {}) {
  return {
    IMAGE_GENERATION_ENABLED: "true",
    IMAGE_JOB_PROCESSOR_ENABLED: "true",
    IMAGE_MAX_COST_USD: "0.015",
    IMAGE_STORAGE: {
      put() {}
    },
    AI: {
      async run() {
        throw new Error("The AI binding must not be called by preflight.");
      }
    },
    ...overrides
  };
}

function reasonCodes(result) {
  return result.reasons.map(reason => reason.code);
}

test("rejects a missing job", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: null
  });

  assert.equal(result.ready, false);
  assert.equal(result.provider, null);
  assert.deepEqual(reasonCodes(result), ["invalid_job"]);
});

test("rejects a non-object job", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: "not-a-job"
  });

  assert.equal(result.ready, false);
  assert.ok(reasonCodes(result).includes("invalid_job"));
});

test("rejects jobs that are not queued", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: validJob({ status: "processing" })
  });

  assert.equal(result.ready, false);
  assert.ok(reasonCodes(result).includes("job_not_queued"));
});

test("rejects missing and too-short prompts", () => {
  for (const prompt of [null, "", "too short"]) {
    const result = inspectImageJobReadiness({
      env: validEnv(),
      job: validJob({ prompt })
    });

    assert.equal(result.ready, false);
    assert.ok(reasonCodes(result).includes("invalid_prompt"));
  }
});

test("reports unavailable image output storage", () => {
  for (const storage of [undefined, {}, { get() {} }]) {
    const result = inspectImageJobReadiness({
      env: validEnv({ IMAGE_STORAGE: storage }),
      job: validJob()
    });

    assert.equal(result.ready, false);
    assert.ok(reasonCodes(result).includes("storage_unavailable"));
  }
});

test("rejects generation when the owner-controlled flag is not true", () => {
  const result = inspectImageJobReadiness({
    env: validEnv({ IMAGE_GENERATION_ENABLED: "false" }),
    job: validJob()
  });

  assert.equal(result.ready, false);
  assert.ok(reasonCodes(result).includes("generation_disabled"));
});

test("rejects processing when the processor flag is not true", () => {
  const result = inspectImageJobReadiness({
    env: validEnv({ IMAGE_JOB_PROCESSOR_ENABLED: "false" }),
    job: validJob()
  });

  assert.equal(result.ready, false);
  assert.ok(reasonCodes(result).includes("processor_disabled"));
});

test("reports a missing image cost ceiling", () => {
  const result = inspectImageJobReadiness({
    env: validEnv({ IMAGE_MAX_COST_USD: undefined }),
    job: validJob()
  });

  assert.equal(result.ready, false);
  assert.ok(reasonCodes(result).includes("image_cost_ceiling_missing"));
});

test("rejects a non-positive or invalid image cost ceiling", () => {
  for (const amount of ["0", "-0.01", "not-a-number"]) {
    const result = inspectImageJobReadiness({
      env: validEnv({ IMAGE_MAX_COST_USD: amount }),
      job: validJob()
    });

    assert.equal(result.ready, false);
    assert.ok(reasonCodes(result).includes("image_cost_ceiling_invalid"));
  }
});

test("rejects a missing provider ID", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: validJob({ providerId: " " })
  });

  assert.equal(result.ready, false);
  assert.equal(result.provider, null);
  assert.ok(reasonCodes(result).includes("invalid_provider"));
});

test("rejects an unknown provider", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: validJob({ providerId: "unknown_provider" })
  });

  assert.equal(result.ready, false);
  assert.equal(result.provider, null);
  assert.ok(reasonCodes(result).includes("unknown_provider"));
});

test("enables the registered provider only with its dedicated runtime flag", () => {
  const disabled = inspectImageJobReadiness({
    env: validEnv(),
    job: validJob()
  });

  assert.ok(reasonCodes(disabled).includes("provider_disabled"));

  const enabled = inspectImageJobReadiness({
    env: validEnv({
      IMAGE_PROVIDER_CLOUDFLARE_FLUX_ENABLED: "true"
    }),
    job: validJob()
  });

  assert.equal(enabled.ready, true);
  assert.deepEqual(enabled.reasons, []);
  assert.equal(enabled.provider.id, "cloudflare_flux");
});

test("rejects the registered provider while it is explicitly disabled", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: validJob()
  });

  assert.equal(result.ready, false);
  assert.equal(result.provider.id, "cloudflare_flux");
  assert.ok(reasonCodes(result).includes("provider_disabled"));
});

test("reports an unavailable Cloudflare AI binding", () => {
  const result = inspectImageJobReadiness({
    env: validEnv({ AI: undefined }),
    job: validJob()
  });

  assert.equal(result.ready, false);
  assert.ok(reasonCodes(result).includes("ai_binding_unavailable"));
  assert.ok(reasonCodes(result).includes("provider_disabled"));
});

test("does not become ready while the provider remains disabled", () => {
  const result = inspectImageJobReadiness({
    env: validEnv(),
    job: validJob()
  });

  assert.equal(result.ready, false);
  assert.ok(result.reasons.length > 0);
  assert.ok(reasonCodes(result).includes("provider_disabled"));
});

console.log("All image job preflight tests passed.");
console.log("No image provider or AI model was executed.");
