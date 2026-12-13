
import {
  buildCharacterIdentity,
  buildCharacterIdentityPrompt
} from "./character-identity-builder.js";

export function buildStoredCharacterIdentityReference(character) {
  if (
    !character ||
    typeof character !== "object" ||
    Array.isArray(character)
  ) {
    throw new TypeError("A stored character record is required.");
  }

  const identityRecord = buildCharacterIdentity({
    name: character.name,
    character_type: character.character_type,
    description: character.description,
    profile: {
      personality: character.personality,
      backstory: character.backstory,
      appearance: character.appearance,
      voice_description: character.voice_description,
      language: character.language,
      target_audience: character.target_audience
    }
  });

  return Object.freeze({
    character_id: character.id ?? null,
    schema_version: identityRecord.schema_version,
    identity: identityRecord.identity,
    completeness: identityRecord.completeness,
    prompt: buildCharacterIdentityPrompt(identityRecord)
  });
}
