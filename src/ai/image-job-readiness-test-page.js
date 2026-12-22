export async function handleImageJobReadinessTestPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/image-job-readiness-test") {
    return null;
  }

  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET", "Cache-Control": "no-store" }
    });
  }

  const html = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Image Job Readiness Check</title>
<style>
*{box-sizing:border-box}
body{font-family:Arial,sans-serif;background:#111827;color:#f9fafb;padding:18px;line-height:1.7}
main{max-width:620px;margin:20px auto;background:#1f2937;padding:22px;border-radius:14px}
h2{margin-top:0}
p{color:#d1d5db}
label{display:block;margin-top:18px}
input,button{width:100%;padding:14px;margin-top:8px;border-radius:8px;font-size:15px}
input{background:#111827;color:white;border:1px solid #4b5563}
button{background:#2563eb;color:white;border:0;font-weight:bold;cursor:pointer}
button:disabled{opacity:.5;cursor:not-allowed}
#result{white-space:pre-wrap;direction:ltr;text-align:left;overflow-wrap:anywhere;background:#111827;padding:14px;border-radius:8px;margin-top:20px;font-size:13px}
.note{font-size:13px;color:#9ca3af}
</style>
</head>
<body>
<main>
<h2>Image Job Readiness Check</h2>
<p>This read-only test checks the saved image job and whether its current configuration is ready.</p>
<p class="note">It does not process the job, call an image provider, or generate an image. Image generation remains disabled.</p>
<label for="jobId">Image Job ID</label>
<input id="jobId" type="number" min="1" step="1" value="1">
<label for="token">ADMIN_API_TOKEN</label>
<input id="token" type="password" autocomplete="off" placeholder="Enter security token">
<button id="checkButton" type="button" onclick="checkReadiness()">Check Job Readiness</button>
<div id="result" role="status" aria-live="polite">Ready for a read-only check.</div>
</main>
<script>
async function checkReadiness(){
  const idInput=document.getElementById("jobId");
  const tokenInput=document.getElementById("token");
  const button=document.getElementById("checkButton");
  const result=document.getElementById("result");
  const id=idInput.value.trim();
  const token=tokenInput.value.trim();

  if(!/^[1-9][0-9]*$/.test(id)){
    result.textContent="Enter a valid positive Image Job ID.";
    return;
  }
  if(!token){
    result.textContent="Enter ADMIN_API_TOKEN.";
    return;
  }

  button.disabled=true;
  result.textContent="Checking saved job and readiness...";
  try{
    const response=await fetch("/api/image-jobs/"+encodeURIComponent(id)+"/readiness",{
      method:"GET",
      headers:{"Authorization":"Bearer "+token},
      cache:"no-store"
    });
    const raw=await response.text();
    let data;
    try{data=JSON.parse(raw)}catch{data={rawResponse:raw}}
    result.textContent="HTTP Status: "+response.status+"\\n\\n"+JSON.stringify(data,null,2);
  }catch(error){
    result.textContent="Request failed: "+error.message;
  }finally{
    tokenInput.value="";
    button.disabled=false;
  }
}
</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
