
import test from "node:test";
import assert from "node:assert/strict";

import {
  prepareCharacterCreation
} from "../src/characters/character-identity-service.js";

test("Prepares a complete character for database creation", () => {
  const result = prepareCharacterCreation({
    name: "Ragnar",
    character_type: "AI storyteller",
    description: "An original fantasy storyteller.",
    status: "draft",
    profile: {
      personality: "Bold and curious.",
      backstory: "An explorer from an ancient fictional world.",
      appearance: "Distinctive fantasy clothing.",
      voice_description: "Deep cinematic narrator voice.",
      language: "English",
      target_audience: "Fantasy fans."
    }
  });

  assert.equal(result.character.name, "Ragnar");
  assert.equal(result.character.status, "draft");
  assert.equal(result.profile.language, "English");
  assert.equal(result.identityRecord.schema_version, "1.0.0");
});

test("Uses draft as the default character status", () => {
  const result = prepareCharacterCreation({
    name: "Ragnar",
    character_type: "Storyteller",
    description: "A fictional storyteller."
  });

  assert.equal(result.character.status, "draft");
});

test("Rejects an invalid character status", () => {
  assert.throws(
    () => prepareCharacterCreation({
      name: "Ragnar",
      character_type: "Storyteller",
      description: "A fictional storyteller.",
      status: "unknown"
    }),
    /Invalid character status/
  );
});

test("Rejects invalid character input", () => {
  assert.throws(
    () => prepareCharacterCreation(null),
    /Character input must be an object/
  );
});

test("Converts empty optional profile fields to null", () => {
  const result = prepareCharacterCreation({
    name: "Ragnar",
    character_type: "Storyteller",
    description: "A fictional storyteller."
  });

  assert.equal(result.profile.personality, null);
  assert.equal(result.profile.backstory, null);
  assert.equal(result.profile.language, null);
});

test("Returns immutable prepared records", () => {
  const result = prepareCharacterCreation({
    name: "Ragnar",
    character_type: "Storyteller",
    description: "A fictional storyteller."
  });

  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.character));
  assert.ok(Object.isFrozen(result.profile));
});

console.log("Character Identity Service tests passed.");
