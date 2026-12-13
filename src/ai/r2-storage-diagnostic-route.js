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

export async function handleR2StorageDiagnosticRoute(request, env) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/admin/r2-diagnostic") {
    return null;
  }

  if (request.method !== "POST") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  const storage = env?.IMAGE_STORAGE;

  if (
    !storage ||
    typeof storage.put !== "function" ||
    typeof storage.get !== "function" ||
    typeof storage.delete !== "function"
  ) {
    return jsonResponse({
      error: "R2 storage is unavailable or missing required operations."
    }, 503);
  }

  const key = `diagnostics/worker-check-${crypto.randomUUID()}.txt`;
  const payload = `Virtual Characters Studio R2 diagnostic: ${crypto.randomUUID()}`;

  let writeSucceeded = false;
  let readSucceeded = false;
  let cleanupSucceeded = false;
  let failure = null;

  try {
    await storage.put(
      key,
      new TextEncoder().encode(payload),
      {
        httpMetadata: {
          contentType: "text/plain; charset=utf-8"
        },
        customMetadata: {
          purpose: "temporary-r2-connectivity-check"
        }
      }
    );
    writeSucceeded = true;

    const object = await storage.get(key);

    if (!object || typeof object.text !== "function") {
      throw new Error("R2 diagnostic object could not be read.");
    }

    const readBack = await object.text();

    if (readBack !== payload) {
      throw new Error("R2 diagnostic content did not match.");
    }

    readSucceeded = true;
  } catch {
    failure = "R2 write/read verification failed.";
  } finally {
    if (writeSucceeded) {
      try {
        await storage.delete(key);
        cleanupSucceeded = true;
      } catch {
        failure = "R2 diagnostic cleanup failed.";
      }
    }
  }

  const success =
    writeSucceeded &&
    readSucceeded &&
    cleanupSucceeded &&
    failure === null;

  return jsonResponse({
    success,
    diagnostic: "r2_write_read_delete",
    write: writeSucceeded,
    read: readSucceeded,
    cleanup: cleanupSucceeded,
    message: success
      ? "R2 write, read, content verification, and cleanup succeeded."
      : failure || "R2 diagnostic did not complete."
  }, success ? 200 : 502);
}
