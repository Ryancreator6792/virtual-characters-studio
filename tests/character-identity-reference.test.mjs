
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildStoredCharacterIdentityReference
} from "../src/characters/character-identity-reference.js";

const storedCharacter = {
  id: 42,
  name: "Ragnar",
  character_type: "AI storyteller",
  description: "An original fantasy storyteller.",
  personality: "Bold and curious.",
  backstory: "An explorer from an ancient fictional world.",
  appearance: "Distinctive fantasy clothing.",
  voice_description: "Deep cinematic narrator voice.",
  language: "English",
  target_audience: "Fantasy fans."
};

test("Reconstructs identity from a stored character row", () => {
  const result = buildStoredCharacterIdentityReference(
    storedCharacter
  );

  assert.equal(result.character_id, 42);
  assert.equal(result.identity.name, "Ragnar");
  assert.equal(result.schema_version, "1.0.0");
});

test("Preserves all stored identity fields", () => {
  const result = buildStoredCharacterIdentityReference(
    storedCharacter
  );

  assert.equal(result.identity.personality, "Bold and curious.");
  assert.equal(
    result.identity.backstory,
    "An explorer from an ancient fictional world."
  );
  assert.equal(
    result.identity.appearance,
    "Distinctive fantasy clothing."
  );
  assert.equal(
    result.identity.voice_description,
    "Deep cinematic narrator voice."
  );
  assert.equal(result.identity.language, "English");
  assert.equal(result.identity.target_audience, "Fantasy fans.");
});

test("Builds a reusable identity prompt", () => {
  const result = buildStoredCharacterIdentityReference(
    storedCharacter
  );

  assert.match(result.prompt, /CHARACTER IDENTITY REFERENCE/);
  assert.match(result.prompt, /Ragnar/);
  assert.match(result.prompt, /Bold and curious/);
  assert.match(result.prompt, /English/);
});

test("Handles empty optional database fields", () => {
  const result = buildStoredCharacterIdentityReference({
    ...storedCharacter,
    personality: null,
    backstory: null,
    appearance: null,
    voice_description: null,
    language: null,
    target_audience: null
  });

  assert.equal(result.identity.personality, "");
  assert.equal(result.identity.backstory, "");
  assert.equal(result.identity.language, "");
  assert.equal(result.completeness.completed_fields, 3);
});

test("Rejects missing required character values", () => {
  assert.throws(
    () => buildStoredCharacterIdentityReference({
      ...storedCharacter,
      name: ""
    }),
    /name is required/
  );
});

test("Rejects missing character descriptions", () => {
  assert.throws(
    () => buildStoredCharacterIdentityReference({
      ...storedCharacter,
      description: ""
    }),
    /description is required/
  );
});

test("Rejects null and invalid stored records", () => {
  assert.throws(
    () => buildStoredCharacterIdentityReference(null),
    /stored character record is required/
  );

  assert.throws(
    () => buildStoredCharacterIdentityReference([]),
    /stored character record is required/
  );
});

console.log("Character Identity Reference tests passed.");
