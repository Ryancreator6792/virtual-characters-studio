
import { getImageJob } from "./image-job-store.js";

import {
  inspectImageJobReadiness
} from "./image-job-preflight.js";

import {
  resolveImageProvider
} from "./image-provider-registry.js";

import {
  executeImageAdapter
} from "./image-adapter-executor.js";

import {
  markImageJobProcessing,
  markImageJobSucceeded,
  markImageJobFailed
} from "./image-job-lifecycle.js";

import {
  reserveImageJobBudget,
  settleImageJobBudget,
  releaseImageJobBudget
} from "./image-budget.js";

function validateEnvironment(env) {
  if (!env || typeof env !== "object") {
    throw new Error("A valid execution environment is required.");
  }

  if (!env.DB || typeof env.DB.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function blockedResult(job, reasons) {
  return {
    processed: false,
    status: "blocked",
    job: {
      id: job.id,
      status: job.status
    },
    reasons
  };
}

function safeErrorMessage(error) {
  const message = typeof error?.message === "string"
    ? error.message.trim()
    : "Image processing failed.";

  return message.slice(0, 2000) || "Image processing failed.";
}

function safeContentType(value) {
  if (
    typeof value === "string" &&
    /^image\/[a-z0-9.+-]+$/i.test(value)
  ) {
    return value.toLowerCase();
  }

  return "image/png";
}

export async function processImageJob({ env, jobId }) {
  validateEnvironment(env);

  const job = await getImageJob({
    db: env.DB,
    jobId
  });

  if (!job) {
    throw new Error("Image job not found.");
  }

  const readiness = inspectImageJobReadiness({
    env,
    job
  });

  const reasons = [...readiness.reasons];

  if (env.IMAGE_JOB_PROCESSOR_ENABLED !== "true") {
    reasons.push({
      code: "processor_disabled",
      message: "The image job processor requires explicit owner approval."
    });
  }

  if (
    !env.IMAGE_STORAGE ||
    typeof env.IMAGE_STORAGE.put !== "function"
  ) {
    reasons.push({
      code: "storage_unavailable",
      message: "Image output storage is not configured."
    });
  }

  if (reasons.length > 0) {
    return blockedResult(job, reasons);
  }

  const provider = resolveImageProvider(
    env,
    job.providerId
  );

  // Reserve budget before changing the job status
  // or making any provider request.
  const attempt = Number(job.attemptCount || 0) + 1;

  let budgetReservation;

  try {
    budgetReservation = await reserveImageJobBudget({
      env,
      job,
      attempt
    });
  } catch (error) {
    return blockedResult(job, [{
      code: "budget_reservation_error",
      message: safeErrorMessage(error)
    }]);
  }

  if (
    !budgetReservation.allowed ||
    !budgetReservation.reserved
  ) {
    return blockedResult(job, [{
      code: "budget_limit_reached",
      message: budgetReservation.reason ||
        "Image generation was blocked because the required budget could not be reserved."
    }]);
  }

  let processing;

  try {
    processing = await markImageJobProcessing({
      db: env.DB,
      jobId: job.id
    });
  } catch (error) {
    // No provider request has been made yet.
    // It is safe to release this reservation.
    try {
      await releaseImageJobBudget({
        db: env.DB,
        requestKey: budgetReservation.requestKey
      });
    } catch {
      // Keep the original transition error.
    }

    const message = error?.message || "";

    if (
      message.includes("transition") ||
      message.includes("conflict")
    ) {
      return {
        processed: false,
        status: "conflict",
        job: {
          id: job.id,
          status: job.status
        }
      };
    }

    throw error;
  }

  const actualAttempt = processing.job.attemptCount;

  const storageKey =
    `image-jobs/${job.id}/attempt-${actualAttempt}.png`;

  let stored = false;

  try {
    const result = await executeImageAdapter({
      env,
      provider,
      prompt: job.prompt
    });

    // The provider has returned successfully.
    // Settle the reservation immediately, before storage.
    // This prevents a storage failure from refunding
    // a model execution that may already have incurred cost.
    await settleImageJobBudget({
      db: env.DB,
      requestKey: budgetReservation.requestKey,
      reservedAmountUsd: budgetReservation.reservedAmountUsd
    });

    if (
      !result ||
      !(result.image instanceof Uint8Array) ||
      result.image.length === 0
    ) {
      throw new Error("The image adapter returned an empty result.");
    }

    const contentType = safeContentType(result.contentType);

    await env.IMAGE_STORAGE.put(
      storageKey,
      result.image,
      {
        httpMetadata: {
          contentType
        },
        customMetadata: {
          imageJobId: String(job.id),
          attempt: String(actualAttempt),
          provider: provider.id
        }
      }
    );

    stored = true;

    const completed = await markImageJobSucceeded({
      db: env.DB,
      jobId: job.id,
      resultStorageKey: storageKey,
      resultContentType: contentType
    });

    return {
      processed: true,
      status: "succeeded",
      job: {
        id: completed.job.id,
        status: completed.job.status,
        resultStorageKey: completed.job.resultStorageKey,
        resultContentType: completed.job.resultContentType,
        attemptCount: completed.job.attemptCount
      },
      budget: {
        settled: true,
        reservedAmountUsd: budgetReservation.reservedAmountUsd
      }
    };

  } catch (error) {
    // Never release the budget here.
    // Once provider execution has started, a thrown error
    // does not prove that the provider incurred no cost.
    // Keeping the reservation is the safer accounting choice.

    if (
      stored &&
      typeof env.IMAGE_STORAGE.delete === "function"
    ) {
      try {
        await env.IMAGE_STORAGE.delete(storageKey);
      } catch {
        // Preserve the original processing error.
      }
    }

    const failed = await markImageJobFailed({
      db: env.DB,
      jobId: job.id,
      errorCode: "IMAGE_JOB_PROCESSING_FAILED",
      errorMessage: safeErrorMessage(error)
    });

    return {
      processed: false,
      status: "failed",
      job: {
        id: failed.job.id,
        status: failed.job.status,
        errorCode: failed.job.errorCode,
        attemptCount: failed.job.attemptCount
      },
      budget: {
        reservationKey: budgetReservation.requestKey,
        settlement: "retained_or_settled"
      }
    };
  }
}
