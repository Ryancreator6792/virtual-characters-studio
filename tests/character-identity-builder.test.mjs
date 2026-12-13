
import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCharacterIdentity,
  buildCharacterIdentityPrompt
} from "../src/characters/character-identity-builder.js";

test("Builds a complete character identity", () => {
  const result = buildCharacterIdentity({
    name: "Ragnar",
    character_type: "AI storyteller",
    description: "An original fantasy storyteller.",
    profile: {
      personality: "Bold and curious.",
      backstory: "A traveler from an ancient fictional world.",
      appearance: "Distinctive fantasy clothing.",
      voice_description: "Deep cinematic narrator voice.",
      language: "English",
      target_audience: "Fantasy and science fiction fans."
    }
  });

  assert.equal(result.schema_version, "1.0.0");
  assert.equal(result.identity.name, "Ragnar");
  assert.equal(result.identity.language, "English");
  assert.equal(result.completeness.total_fields, 9);
  assert.equal(result.completeness.completed_fields, 9);
  assert.ok(Object.isFrozen(result));
});

test("Rejects missing required fields", () => {
  assert.throws(
    () => buildCharacterIdentity({
      name: "Ragnar",
      description: "A storyteller."
    }),
    /character_type/
  );
});

test("Rejects empty required values", () => {
  assert.throws(
    () => buildCharacterIdentity({
      name: "   ",
      character_type: "Storyteller",
      description: "A storyteller."
    }),
    /name is required/
  );
});

test("Rejects invalid profile data", () => {
  assert.throws(
    () => buildCharacterIdentity({
      name: "Ragnar",
      character_type: "Storyteller",
      description: "A storyteller.",
      profile: "invalid"
    }),
    /profile must be an object/
  );
});

test("Rejects non-string profile fields", () => {
  assert.throws(
    () => buildCharacterIdentity({
      name: "Ragnar",
      character_type: "Storyteller",
      description: "A storyteller.",
      profile: {
        language: 123
      }
    }),
    /language must be a string/
  );
});

test("Rejects fields exceeding their length limits", () => {
  assert.throws(
    () => buildCharacterIdentity({
      name: "R".repeat(101),
      character_type: "Storyteller",
      description: "A storyteller."
    }),
    /name exceeds 100 characters/
  );
});

test("Allows optional profile fields to be empty", () => {
  const result = buildCharacterIdentity({
    name: "Ragnar",
    character_type: "Storyteller",
    description: "A storyteller."
  });

  assert.equal(result.identity.personality, "");
  assert.equal(result.identity.backstory, "");
  assert.equal(result.completeness.completed_fields, 3);
});

test("Creates a consistent identity reference prompt", () => {
  const identity = buildCharacterIdentity({
    name: "Ragnar",
    character_type: "AI storyteller",
    description: "An original fantasy storyteller.",
    profile: {
      personality: "Bold and curious.",
      appearance: "Distinctive fantasy clothing.",
      language: "English"
    }
  });

  const prompt = buildCharacterIdentityPrompt(identity);

  assert.match(prompt, /CHARACTER IDENTITY REFERENCE/);
  assert.match(prompt, /Ragnar/);
  assert.match(prompt, /Bold and curious/);
  assert.match(prompt, /English/);
});

test("Rejects invalid identity records when building prompts", () => {
  assert.throws(
    () => buildCharacterIdentityPrompt({
      schema_version: "2.0.0",
      identity: {}
    }),
    /valid character identity/
  );
});

console.log("Character Identity Builder tests passed.");
