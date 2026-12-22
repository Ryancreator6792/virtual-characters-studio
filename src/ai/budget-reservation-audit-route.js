
import {
  listStaleAIBudgetReservations
} from "./budget-reservation-audit.js";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.ADMIN_API_TOKEN;

  return Boolean(
    token &&
    request.headers.get("Authorization") === `Bearer ${token}`
  );
}

function readPositiveInteger(value, fallback, maximum) {
  if (value === null) {
    return fallback;
  }

  if (!/^[1-9][0-9]*$/.test(value)) {
    return null;
  }

  const number = Number(value);

  if (
    !Number.isSafeInteger(number) ||
    number > maximum
  ) {
    return null;
  }

  return number;
}

export async function handleBudgetReservationAuditRoute(
  request,
  env
) {
  const url = new URL(request.url);

  if (
    url.pathname !== "/api/ai/budget-reservations/audit"
  ) {
    return null;
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (
    !env?.DB ||
    typeof env.DB.prepare !== "function"
  ) {
    return jsonResponse({
      error: "Database is unavailable."
    }, 503);
  }

  const olderThanMinutes = readPositiveInteger(
    url.searchParams.get("olderThanMinutes"),
    30,
    10080
  );

  const limit = readPositiveInteger(
    url.searchParams.get("limit"),
    50,
    100
  );

  if (
    olderThanMinutes === null ||
    limit === null
  ) {
    return jsonResponse({
      error:
        "Invalid query parameters. olderThanMinutes must be 1-10080 and limit must be 1-100."
    }, 400);
  }

  try {
    const report = await listStaleAIBudgetReservations({
      db: env.DB,
      olderThanMinutes,
      limit
    });

    return jsonResponse({
      ...report,
      safety: {
        readOnly: true,
        automaticReleaseEnabled: false,
        reservationModificationEnabled: false,
        aiCallsEnabled: false,
        paidServicesEnabled: false
      }
    });
  } catch {
    return jsonResponse({
      error: "Budget reservation audit failed."
    }, 500);
  }
}
