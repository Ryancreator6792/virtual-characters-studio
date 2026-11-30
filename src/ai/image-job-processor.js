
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

import {
  storeGeneratedImage,
  deleteStoredImage
} from "./image-storage.js";

const DEFAULT_DEPENDENCIES = Object.freeze({
  getImageJob,
  inspectImageJobReadiness,
  resolveImageProvider,
  executeImageAdapter,
  markImageJobProcessing,
  markImageJobSucceeded,
  markImageJobFailed,
  reserveImageJobBudget,
  settleImageJobBudget,
  releaseImageJobBudget,
  storeGeneratedImage,
  deleteStoredImage
});

const ALLOWED_DEPENDENCIES = new Set(
  Object.keys(DEFAULT_DEPENDENCIES)
);

function createDependencies(overrides) {
  if (
    overrides === null ||
    typeof overrides !== "object" ||
    Array.isArray(overrides)
  ) {
    throw new Error("Processor dependencies must be an object.");
  }

  for (const key of Object.keys(overrides)) {
    if (!ALLOWED_DEPENDENCIES.has(key)) {
      throw new Error(`Unknown processor dependency: ${key}`);
    }

    if (typeof overrides[key] !== "function") {
      throw new Error(`Processor dependency must be a function: ${key}`);
    }
  }

  return Object.freeze({
    ...DEFAULT_DEPENDENCIES,
    ...overrides
  });
}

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

async function readLatestJob(deps, db, jobId) {
  try {
    return await deps.getImageJob({ db, jobId });
  } catch {
    return null;
  }
}

async function safelyReleaseReservation(deps, db, requestKey) {
  try {
    return await deps.releaseImageJobBudget({
      db,
      requestKey
    });
  } catch {
    return null;
  }
}

async function safelyDeleteImage(deps, storage, key) {
  try {
    return await deps.deleteStoredImage({
      storage,
      key
    });
  } catch {
    return {
      deleted: false,
      reason: "cleanup_failed"
    };
  }
}

function reconciliationResult(jobId, reason, details = {}) {
  return {
    processed: false,
    status: "reconciliation_required",
    job: {
      id: jobId,
      status: details.jobStatus ?? "unknown"
    },
    reason,
    budget: details.budget ?? "reservation_retained",
    storage: details.storage ?? "not_confirmed"
  };
}

export function createImageJobProcessor(overrides = {}) {
  const deps = createDependencies(overrides);

  return async function processImageJobWithDependencies({
    env,
    jobId
  }) {
    validateEnvironment(env);

    const job = await deps.getImageJob({
      db: env.DB,
      jobId
    });

    if (!job) {
      throw new Error("Image job not found.");
    }

    const readiness = deps.inspectImageJobReadiness({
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

    const provider = deps.resolveImageProvider(
      env,
      job.providerId
    );

    const attempt = Number(job.attemptCount || 0) + 1;

    let budgetReservation;

    try {
      budgetReservation = await deps.reserveImageJobBudget({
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
      !budgetReservation?.allowed ||
      !budgetReservation?.reserved
    ) {
      return blockedResult(job, [{
        code: "budget_limit_reached",
        message: budgetReservation?.reason ||
          "Image generation was blocked because the required budget could not be reserved."
      }]);
    }

    let processing;

    try {
      processing = await deps.markImageJobProcessing({
        db: env.DB,
        jobId: job.id
      });
    } catch (error) {
      const latestJob = await readLatestJob(
        deps,
        env.DB,
        job.id
      );

      if (!latestJob) {
        return reconciliationResult(
          job.id,
          "The job transition outcome could not be confirmed.",
          {
            budget: "reservation_retained"
          }
        );
      }

      if (
        latestJob.status === "processing" &&
        Number(latestJob.attemptCount) > Number(job.attemptCount)
      ) {
        return reconciliationResult(
          job.id,
          "The job entered processing, but this request did not confirm the transition. No provider call was started.",
          {
            jobStatus: latestJob.status,
            budget: "reservation_retained"
          }
        );
      }

      await safelyReleaseReservation(
        deps,
        env.DB,
        budgetReservation.requestKey
      );

      const message = error?.message || "";

      if (
        message.includes("transition") ||
        message.includes("conflict") ||
        latestJob.status !== "queued"
      ) {
        return {
          processed: false,
          status: "conflict",
          job: {
            id: latestJob.id,
            status: latestJob.status
          }
        };
      }

      return reconciliationResult(
        job.id,
        "The processing transition failed. The reservation release was attempted.",
        {
          jobStatus: latestJob.status,
          budget: "release_attempted"
        }
      );
    }

    const actualAttempt = processing.job.attemptCount;

    const storageKey =
      `image-jobs/${job.id}/attempt-${actualAttempt}.png`;

    let storageWriteAttempted = false;
    let settlement = null;
    let storageResult = null;

    try {
      const result = await deps.executeImageAdapter({
        env,
        provider,
        prompt: job.prompt
      });

      if (
        !result ||
        !(result.image instanceof Uint8Array) ||
        result.image.length === 0
      ) {
        throw new Error("The image adapter returned an empty result.");
      }

      settlement = await deps.settleImageJobBudget({
        db: env.DB,
        requestKey: budgetReservation.requestKey,
        reservedAmountUsd: budgetReservation.reservedAmountUsd
      });

      const expectedSettlements = Number(
        budgetReservation.budgetsReserved
      );

      if (
        !settlement ||
        settlement.settled !== true ||
        !Number.isSafeInteger(expectedSettlements) ||
        expectedSettlements < 1 ||
        settlement.updated !== expectedSettlements
      ) {
        throw new Error(
          "Image budget settlement could not be fully confirmed."
        );
      }

      storageWriteAttempted = true;

      storageResult = await deps.storeGeneratedImage({
        storage: env.IMAGE_STORAGE,
        key: storageKey,
        image: result.image,
        contentType: result.contentType,
        metadata: {
          imageJobId: String(job.id),
          attempt: String(actualAttempt),
          provider: provider.id
        }
      });

      const completed = await deps.markImageJobSucceeded({
        db: env.DB,
        jobId: job.id,
        resultStorageKey: storageResult.key,
        resultContentType: storageResult.contentType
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
          settlements: settlement.updated,
          reservedAmountUsd: budgetReservation.reservedAmountUsd
        },
        storage: {
          stored: storageResult.stored,
          size: storageResult.size,
          contentType: storageResult.contentType
        }
      };

    } catch (error) {
      const latestJob = await readLatestJob(
        deps,
        env.DB,
        job.id
      );

      if (
        latestJob?.status === "succeeded" &&
        latestJob.resultStorageKey === storageKey
      ) {
        return {
          processed: true,
          status: "succeeded",
          job: {
            id: latestJob.id,
            status: latestJob.status,
            resultStorageKey: latestJob.resultStorageKey,
            resultContentType: latestJob.resultContentType,
            attemptCount: latestJob.attemptCount
          },
          budget: {
            settled: settlement?.settled === true,
            settlements: settlement?.updated ?? 0,
            reservedAmountUsd: budgetReservation.reservedAmountUsd
          },
          storage: {
            stored: true,
            size: storageResult?.size ?? null,
            contentType: storageResult?.contentType ??
              latestJob.resultContentType
          },
          note: "Success was confirmed by reading the persisted job."
        };
      }

      if (!latestJob) {
        return reconciliationResult(
          job.id,
          safeErrorMessage(error),
          {
            budget: settlement?.settled === true
              ? "settled"
              : "reservation_retained_or_partially_settled",
            storage: storageWriteAttempted
              ? "write_outcome_unknown"
              : "not_written"
          }
        );
      }

      let cleanup = {
        deleted: false,
        reason: "no_storage_write_attempted"
      };

      if (storageWriteAttempted) {
        cleanup = await safelyDeleteImage(
          deps,
          env.IMAGE_STORAGE,
          storageKey
        );
      }

      if (latestJob.status !== "processing") {
        return {
          processed: false,
          status: latestJob.status,
          job: {
            id: latestJob.id,
            status: latestJob.status,
            errorCode: latestJob.errorCode
          },
          budget: {
            reservationKey: budgetReservation.requestKey,
            settlement: settlement?.settled === true
              ? "settled"
              : "retained_or_partially_settled"
          },
          storage: cleanup
        };
      }

      let failed;

      try {
        failed = await deps.markImageJobFailed({
          db: env.DB,
          jobId: job.id,
          errorCode: "IMAGE_JOB_PROCESSING_FAILED",
          errorMessage: safeErrorMessage(error)
        });
      } catch {
        const reconciledJob = await readLatestJob(
          deps,
          env.DB,
          job.id
        );

        if (!reconciledJob) {
          return reconciliationResult(
            job.id,
            "Failure status could not be confirmed.",
            {
              jobStatus: "unknown",
              budget: settlement?.settled === true
                ? "settled"
                : "reservation_retained_or_partially_settled",
              storage: cleanup
            }
          );
        }

        return {
          processed: false,
          status: reconciledJob.status,
          job: {
            id: reconciledJob.id,
            status: reconciledJob.status,
            errorCode: reconciledJob.errorCode
          },
          budget: {
            reservationKey: budgetReservation.requestKey,
            settlement: settlement?.settled === true
              ? "settled"
              : "retained_or_partially_settled"
          },
          storage: cleanup
        };
      }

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
          settlement: settlement?.settled === true
            ? "settled"
            : "retained_or_partially_settled"
        },
        storage: cleanup
      };
    }
  };
}

export const processImageJob = createImageJobProcessor();
