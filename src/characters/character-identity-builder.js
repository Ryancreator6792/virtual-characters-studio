
const TEXT_LIMITS = {
  name: 100,
  character_type: 80,
  description: 2000,
  personality: 2000,
  backstory: 4000,
  appearance: 2000,
  voice_description: 1000,
  language: 60,
  target_audience: 300
};

const REQUIRED_FIELDS = [
  "name",
  "character_type",
  "description"
];

function cleanText(value, field) {
  if (typeof value !== "string") {
    throw new TypeError(`${field} must be a string.`);
  }

  const normalized = value.trim();

  if (normalized.length > TEXT_LIMITS[field]) {
    throw new RangeError(
      `${field} exceeds ${TEXT_LIMITS[field]} characters.`
    );
  }

  return normalized;
}

function optionalText(value, field) {
  if (value === undefined || value === null) {
    return "";
  }

  return cleanText(value, field);
}

export function buildCharacterIdentity(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Character input must be an object.");
  }

  const profile = input.profile ?? {};

  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    throw new TypeError("Character profile must be an object.");
  }

  const source = {
    name: input.name,
    character_type: input.character_type,
    description: input.description,
    personality: profile.personality,
    backstory: profile.backstory,
    appearance: profile.appearance,
    voice_description: profile.voice_description,
    language: profile.language,
    target_audience: profile.target_audience
  };

  const identity = {};

  for (const field of REQUIRED_FIELDS) {
    identity[field] = cleanText(source[field], field);

    if (!identity[field]) {
      throw new Error(`${field} is required.`);
    }
  }

  for (const field of Object.keys(TEXT_LIMITS)) {
    if (REQUIRED_FIELDS.includes(field)) {
      continue;
    }

    identity[field] = optionalText(source[field], field);
  }

  return Object.freeze({
    schema_version: "1.0.0",
    identity,
    completeness: {
      required_fields: REQUIRED_FIELDS.length,
      completed_fields: Object.values(identity)
        .filter(value => value.length > 0).length,
      total_fields: Object.keys(identity).length
    }
  });
}

export function buildCharacterIdentityPrompt(identityRecord) {
  if (
    !identityRecord ||
    identityRecord.schema_version !== "1.0.0" ||
    !identityRecord.identity
  ) {
    throw new TypeError("A valid character identity record is required.");
  }

  const identity = identityRecord.identity;

  const sections = [
    ["Character name", identity.name],
    ["Character type", identity.character_type],
    ["Core description", identity.description],
    ["Personality", identity.personality],
    ["Backstory", identity.backstory],
    ["Visual appearance", identity.appearance],
    ["Voice identity", identity.voice_description],
    ["Primary language", identity.language],
    ["Target audience", identity.target_audience]
  ];

  const lines = [
    "CHARACTER IDENTITY REFERENCE",
    "Use this reference to preserve the character's identity.",
    "Do not invent conflicting identity details."
  ];

  for (const [label, value] of sections) {
    if (value) {
      lines.push("", `${label}:`, value);
    }
  }

  return lines.join("\n");
}
