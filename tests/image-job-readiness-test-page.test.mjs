import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import {
  handleImageJobReadinessTestPageRoute
} from "../src/ai/image-job-readiness-test-page.js";

test("returns null for unrelated routes", async () => {
  const response = await handleImageJobReadinessTestPageRoute(
    new Request("https://example.com/health")
  );
  assert.equal(response, null);
});

test("serves a no-store mobile-friendly read-only readiness page", async () => {
  const response = await handleImageJobReadinessTestPageRoute(
    new Request("https://example.com/image-job-readiness-test")
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(html, /Image Job Readiness Check/);
  assert.match(html, /api\/image-jobs\//);
  assert.match(html, /Authorization/);
  assert.match(html, /Check Job Readiness/);
  assert.match(html, /does not process the job/);
  assert.doesNotMatch(html, /\/process/);

  const script = html.split("<script>")[1]?.split("</script>")[0];
  assert.ok(script, "readiness page must include its browser script");
  assert.doesNotThrow(() => new vm.Script(script), "browser script must be valid JavaScript");
  assert.ok(script.includes(String.raw`+"\n\n"+`), "response output must preserve escaped line breaks");
});

test("rejects non-GET methods", async () => {
  const response = await handleImageJobReadinessTestPageRoute(
    new Request("https://example.com/image-job-readiness-test", {
      method: "POST"
    })
  );
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
});

console.log("Image job readiness test page tests passed.");
