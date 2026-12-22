
import { buildCharacterIdentity } from "./character-identity-builder.js";

const PROFILE_FIELDS = [
  "personality",
  "backstory",
  "appearance",
  "voice_description",
  "language",
  "target_audience"
];

const CHARACTER_STATUSES = [
  "draft",
  "active",
  "paused",
  "archived"
];

function validateInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Character input must be an object.");
  }
}

function normalizeStatus(status) {
  const value = status ?? "draft";

  if (
    typeof value !== "string" ||
    !CHARACTER_STATUSES.includes(value)
  ) {
    throw new Error("Invalid character status.");
  }

  return value;
}

export function prepareCharacterCreation(input) {
  validateInput(input);

  const identityRecord = buildCharacterIdentity(input);
  const identity = identityRecord.identity;

  const character = Object.freeze({
    name: identity.name,
    character_type: identity.character_type,
    description: identity.description,
    status: normalizeStatus(input.status)
  });

  const profile = {};

  for (const field of PROFILE_FIELDS) {
    profile[field] = identity[field] || null;
  }

  Object.freeze(profile);

  return Object.freeze({
    character,
    profile,
    identityRecord
  });
}
