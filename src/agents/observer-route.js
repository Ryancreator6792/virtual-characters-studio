
import { runObserverChecks } from "./observer-checks.js";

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

export async function handleObserverRoute(request, env) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/system/observer") {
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

  try {
    const report = await runObserverChecks({ env });

    return jsonResponse({
      success: true,
      report
    });
  } catch {
    return jsonResponse({
      error: "System Observer inspection failed."
    }, 500);
  }
}
