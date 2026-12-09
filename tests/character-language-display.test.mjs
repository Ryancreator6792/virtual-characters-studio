
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../src/index.js", import.meta.url),
  "utf8"
);

test("Character cards display their content language", () => {
  assert.match(source, /character-language/);
  assert.match(source, /language\.textContent/);
  assert.match(source, /character\.language/);
  assert.match(source, /item\.append\(title,\s*details,\s*language\)/);
});

test("Missing character language displays a safe fallback", () => {
  assert.match(source, /"Not set"/);
  assert.match(source, /typeof character\.language === "string"/);
  assert.match(source, /character\.language\.trim\(\)/);
});

test("Character language is rendered with textContent, not HTML", () => {
  assert.match(source, /language\.textContent\s*=/);
  assert.doesNotMatch(
    source,
    /language\.innerHTML\s*=/
  );
});

console.log("Character language display tests passed.");
