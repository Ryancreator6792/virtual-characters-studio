
import {
  createImageJob,
  getImageJob,
  listImageJobs
} from "./image-job-store.js";

import {
  cancelImageJob
} from "./image-job-lifecycle.js";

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

function buildPortraitPrompt(character) {
  const name = character.name || "Original fictional character";
  const description = character.description || "";
  const appearance = character.appearance ||
    "Create a distinctive and visually memorable appearance.";
  const personality = character.personality ||
    "Confident, expressive and charismatic.";

  return `
Create an exceptionally beautiful, premium-quality cinematic portrait
of an original fictional character named ${name}.

CHARACTER DESCRIPTION:
${description}

PHYSICAL APPEARANCE:
${appearance}

PERSONALITY:
${personality}

VISUAL DIRECTION:
High-end Hollywood fantasy and science-fiction character concept art.
Extremely attractive and memorable facial features.
Beautifully detailed eyes, realistic skin texture and sophisticated hair.
Distinctive visual identity and carefully designed wardrobe.
Professional cinematic lighting, dramatic atmosphere and rich details.
Natural facial proportions, anatomically correct features.
Shoulders-up portrait, face clearly visible and centered.
Premium film production quality, photorealistic artistic finish.

IMPORTANT:
The character must have a recognizable and consistent appearance.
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
      c.description,
      p.appearance,
      p.personality
    FROM characters c
    LEFT JOIN character_profiles p
      ON p.character_id = c.id
    WHERE c.id = ?
    LIMIT 1
  `).bind(id).first();

  if (!character) {
    throw new Error("Character not found.");
  }

  const prompt = buildPortraitPrompt(character);

  const safeMetadata = {
    ...safeInputMetadata,
    characterName: character.name || null,
    promptVersion: "portrait-v1"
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
