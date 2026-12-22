
import {
  createImageJob,
  getImageJob,
  listImageJobs
} from "./image-job-store.js";

import {
  cancelImageJob
} from "./image-job-lifecycle.js";

import {
  buildStoredCharacterIdentityReference
} from "../characters/character-identity-reference.js";

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid Cloudflare D1 database is required.");
  }
}

function validateCharacterId(value) {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error("characterId must be a positive integer.");
  }

  return id;
}

function validateMetadata(metadata) {
  if (metadata === null) {
    return {};
  }

  if (
    typeof metadata !== "object" ||
    Array.isArray(metadata) ||
    (
      Object.getPrototypeOf(metadata) !== Object.prototype &&
      Object.getPrototypeOf(metadata) !== null
    )
  ) {
    throw new Error("metadata must be a plain object or null.");
  }

  return metadata;
}

function buildPortraitPrompt(identityReference) {
  return `
${identityReference.prompt}

PORTRAIT GENERATION DIRECTION:
Create an exceptionally beautiful, premium-quality cinematic portrait
of the exact original fictional character defined above.

VISUAL DIRECTION:
High-end Hollywood fantasy and science-fiction character concept art.
Extremely attractive and memorable facial features.
Beautifully detailed eyes, realistic skin texture and sophisticated hair.
Distinctive visual identity and carefully designed wardrobe.
Professional cinematic lighting, dramatic atmosphere and rich details.
Natural facial proportions, anatomically correct features.
Shoulders-up portrait, face clearly visible and centered.
Premium film production quality, photorealistic artistic finish.

IDENTITY CONSISTENCY RULES:
Preserve the character name, core appearance, personality and backstory.
Do not redesign the face, hair, wardrobe identity or defining visual traits.
Do not introduce details that conflict with the identity reference.
Create an original fictional design.
No text, no letters, no logos, no watermark.
`.trim();
}

export async function createCharacterPortraitJob({
  db,
  characterId,
  providerId = "cloudflare_flux",
  modelId = null,
  idempotencyKey = null,
  metadata = null
}) {
  validateDatabase(db);

  const id = validateCharacterId(characterId);
  const safeInputMetadata = validateMetadata(metadata);

  const character = await db.prepare(`
    SELECT
      c.id,
      c.name,
      c.character_type,
      c.description,
      p.personality,
      p.backstory,
      p.appearance,
      p.voice_description,
      p.language,
      p.target_audience
    FROM characters c
    LEFT JOIN character_profiles p
      ON p.character_id = c.id
    WHERE c.id = ?
    LIMIT 1
  `).bind(id).first();

  if (!character) {
    throw new Error("Character not found.");
  }

  const identityReference = buildStoredCharacterIdentityReference({
    ...character,
    character_type: character.character_type || "Original fictional character"
  });
  const prompt = buildPortraitPrompt(identityReference);

  const safeMetadata = {
    ...safeInputMetadata,
    characterName: character.name || null,
    promptVersion: "portrait-v2-identity-reference",
    identitySchemaVersion: identityReference.schema_version,
    identityCompleteness: identityReference.completeness
  };

  return createImageJob({
    db,
    characterId: id,
    providerId,
    modelId,
    prompt,
    idempotencyKey,
    metadata: safeMetadata
  });
}

export async function getCharacterPortraitJob({
  db,
  jobId
}) {
  validateDatabase(db);

  return getImageJob({
    db,
    jobId
  });
}

export async function listCharacterPortraitJobs({
  db,
  characterId = null,
  status = null,
  limit = 20
}) {
  validateDatabase(db);

  return listImageJobs({
    db,
    characterId,
    status,
    limit
  });
}

export async function cancelCharacterPortraitJob({
  db,
  jobId
}) {
  validateDatabase(db);

  return cancelImageJob({
    db,
    jobId
  });
}
