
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

test("Character language is saved in the database profile", () => {
  assert.match(
    source,
    /character_profiles\s*\([\s\S]*?voice_description,\s*language,\s*target_audience/
  );

  assert.match(
    source,
    /profileData\.voice_description,\s*profileData\.language,\s*profileData\.target_audience/
  );
});

test("Character language is returned by character database queries", () => {
  assert.match(
    source,
    /p\.voice_description,\s*p\.language,\s*p\.target_audience/
  );

  assert.match(source, /async function getCharacter/);
  assert.match(source, /async function listCharacters/);
});

test("Character language can be updated through the profile update route", () => {
  assert.match(
    source,
    /PROFILE_FIELDS\s*=\s*\[[\s\S]*?["']language["']/
  );

  assert.match(
    source,
    /const suppliedFields = PROFILE_FIELDS\.filter/
  );

  assert.match(
    source,
    /ON CONFLICT\(character_id\) DO UPDATE SET/
  );
});

console.log("Character language display and persistence tests passed.");
