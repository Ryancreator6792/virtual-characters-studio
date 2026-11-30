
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

async function readLatestJob(db, jobId) {
  try {
    return await getImageJob({ db, jobId });
  } catch {
    return null;
  }
}

async function safelyReleaseReservation(db, requestKey) {
  try {
    return await releaseImageJobBudget({
      db,
      requestKey
    });
  } catch {
    return null;
  }
}

async function safelyDeleteImage(storage, key) {
  try {
    return await deleteStoredImage({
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
    processing = await markImageJobProcessing({
      db: env.DB,
      jobId: job.id
    });
  } catch (error) {
    // The database may have committed the transition even if
    // the follow-up read failed. Never release budget blindly.
    const latestJob = await readLatestJob(env.DB, job.id);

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
    const result = await executeImageAdapter({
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

    // Conservatively settle the full approved ceiling.
    settlement = await settleImageJobBudget({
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

    // Mark the write as attempted before calling storage.
    // A failed response does not always prove no object was written.
    storageWriteAttempted = true;

    storageResult = await storeGeneratedImage({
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

    const completed = await markImageJobSucceeded({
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
    // Once provider execution has started, do not release the
    // reservation merely because a later operation failed.
    const latestJob = await readLatestJob(env.DB, job.id);

    // The success update may have committed even if its
    // follow-up read failed. Preserve the stored object.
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

    // If the database cannot be read, do not delete a possibly
    // valid object or overwrite an unknown job state.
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
      failed = await markImageJobFailed({
        db: env.DB,
        jobId: job.id,
        errorCode: "IMAGE_JOB_PROCESSING_FAILED",
        errorMessage: safeErrorMessage(error)
      });
    } catch {
      const reconciledJob = await readLatestJob(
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
}
