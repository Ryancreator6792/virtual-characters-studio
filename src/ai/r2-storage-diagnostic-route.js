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

function diagnosticPage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#111827">
<title>R2 Storage Diagnostic</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:24px;background:#111827;color:#f9fafb;font-family:Arial,sans-serif}
main{max-width:520px;margin:8vh auto}
section{background:#1f2937;border:1px solid #374151;border-radius:14px;padding:22px}
p{color:#cbd5e1;line-height:1.6}
label{display:block;margin:20px 0 8px}
input,button{width:100%;padding:14px;border-radius:9px;font-size:16px}
input{background:#111827;border:1px solid #4b5563;color:white}
button{margin-top:14px;background:#2563eb;color:white;border:0;font-weight:bold}
button:disabled{opacity:.55}
#result{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:18px;line-height:1.6}
.small{font-size:13px;color:#9ca3af}
</style>
</head>
<body>
<main>
<section>
<h1>R2 Storage Diagnostic</h1>
<p>This safe check writes a tiny temporary text object, reads it back, verifies its content, and deletes it.</p>
<p class="small">No image generation or AI request is performed.</p>
<label for="token">ADMIN_API_TOKEN</label>
<input id="token" type="password" autocomplete="off" placeholder="Enter admin token">
<button id="run" type="button">Run R2 storage test</button>
<div id="result" role="status" aria-live="polite"></div>
</section>
</main>
<script>
const button=document.getElementById("run");
const tokenInput=document.getElementById("token");
const result=document.getElementById("result");
button.addEventListener("click",async()=>{
 const token=tokenInput.value;
 if(!token){result.textContent="Enter the admin token first.";return;}
 button.disabled=true;
 result.textContent="Testing R2 write, read, and cleanup...";
 try{
  const response=await fetch("/api/admin/r2-diagnostic",{
   method:"POST",
   headers:{Authorization:"Bearer "+token}
  });
  const data=await response.json();
  result.textContent=
   "HTTP "+response.status+"\\n"+
   "Write: "+Boolean(data.write)+"\\n"+
   "Read and verify: "+Boolean(data.read)+"\\n"+
   "Cleanup: "+Boolean(data.cleanup)+"\\n"+
   (data.message||data.error||"No diagnostic message.");
 }catch(error){
  result.textContent="Request failed. Check the connection and try again.";
 }finally{
  tokenInput.value="";
  button.disabled=false;
 }
});
</script>
</body>
</html>`;
}

export async function handleR2StorageDiagnosticRoute(request, env) {
  const url = new URL(request.url);

  if (url.pathname === "/r2-storage-test") {
    if (request.method !== "GET") {
      return jsonResponse({
        error: "Method not allowed."
      }, 405);
    }

    return new Response(diagnosticPage(), {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }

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
