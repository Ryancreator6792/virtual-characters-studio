import { getImageProvider } from "./image-provider-registry.js";

function addReason(reasons, code, message) {
  reasons.push({ code, message });
}

function hasValidImageCostCeiling(env) {
  const raw = env?.IMAGE_MAX_COST_USD;

  if (
    raw === null ||
    raw === undefined ||
    String(raw).trim() === ""
  ) {
    return "missing";
  }

  const amount = Number(raw);

  if (!Number.isFinite(amount) || amount <= 0) {
    return "invalid";
  }

  return "valid";
}

export function inspectImageJobReadiness({ env, job }) {
  const reasons = [];

  if (!job || typeof job !== "object") {
    addReason(
      reasons,
      "invalid_job",
      "A valid image job is required."
    );

    return {
      ready: false,
      reasons,
      provider: null
    };
  }

  if (job.status !== "queued") {
    addReason(
      reasons,
      "job_not_queued",
      "Only queued image jobs can be processed."
    );
  }

  if (
    typeof job.prompt !== "string" ||
    job.prompt.trim().length < 20
  ) {
    addReason(
      reasons,
      "invalid_prompt",
      "The image job requires a valid prompt."
    );
  }

  if (env?.IMAGE_GENERATION_ENABLED !== "true") {
    addReason(
      reasons,
      "generation_disabled",
      "Image generation requires explicit owner approval."
    );
  }

  if (env?.IMAGE_JOB_PROCESSOR_ENABLED !== "true") {
    addReason(
      reasons,
      "processor_disabled",
      "The image job processor requires explicit owner approval."
    );
  }

  const costCeilingStatus = hasValidImageCostCeiling(env);

  if (costCeilingStatus === "missing") {
    addReason(
      reasons,
      "image_cost_ceiling_missing",
      "IMAGE_MAX_COST_USD must be configured before image processing."
    );
  } else if (costCeilingStatus === "invalid") {
    addReason(
      reasons,
      "image_cost_ceiling_invalid",
      "IMAGE_MAX_COST_USD must be a positive USD amount."
    );
  }

  if (
    !env?.IMAGE_STORAGE ||
    typeof env.IMAGE_STORAGE.put !== "function"
  ) {
    addReason(
      reasons,
      "storage_unavailable",
      "Image output storage is not configured."
    );
  }

  const providerId = job.providerId;

  if (
    typeof providerId !== "string" ||
    !providerId.trim()
  ) {
    addReason(
      reasons,
      "invalid_provider",
      "A valid image provider ID is required."
    );

    return {
      ready: false,
      reasons,
      provider: null
    };
  }

  const provider = getImageProvider(providerId, env);

  if (!provider) {
    addReason(
      reasons,
      "unknown_provider",
      "The requested image provider is not registered."
    );

    return {
      ready: false,
      reasons,
      provider: null
    };
  }

  if (!provider.enabled) {
    addReason(
      reasons,
      "provider_disabled",
      "The requested image provider is disabled."
    );
  }

  if (
    provider.binding === "AI" &&
    (
      !env?.AI ||
      typeof env.AI.run !== "function"
    )
  ) {
    addReason(
      reasons,
      "ai_binding_unavailable",
      "The Cloudflare AI binding is unavailable."
    );
  }

  return {
    ready: reasons.length === 0,
    reasons,
    provider: {
      id: provider.id,
      name: provider.name,
      adapter: provider.adapter,
      model: provider.model
    }
  };
}
