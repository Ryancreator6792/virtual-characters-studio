
function positiveId(value, fieldName) {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }

  return id;
}

function safeValue(value, maxLength = 3000) {
  if (typeof value === "string") {
    return value.trim().slice(0, maxLength);
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return null;
}

function pickFields(row, fields) {
  const result = {};

  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(row, field)) {
      result[field] = safeValue(row[field]);
    }
  }

  return result;
}

const PROJECT_FIELDS = [
  "id",
  "name",
  "title",
  "description",
  "genre",
  "target_audience",
  "language",
  "status",
  "created_at"
];

const CHARACTER_FIELDS = [
  "id",
  "project_id",
  "name",
  "character_type",
  "description",
  "status",
  "created_at",
  "personality",
  "backstory",
  "appearance",
  "voice_description",
  "language",
  "target_audience"
];

export async function getAgentContext({
  db,
  projectId = null,
  characterId = null
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }

  if (projectId === null && characterId === null) {
    return null;
  }

  let safeProjectId = projectId === null
    ? null
    : positiveId(projectId, "projectId");

  let character = null;

  if (characterId !== null) {
    const safeCharacterId = positiveId(
      characterId,
      "characterId"
    );

    const characterRow = await db.prepare(`
      SELECT
        c.id,
        c.project_id,
        c.name,
        c.character_type,
        c.description,
        c.status,
        c.created_at,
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
    `).bind(safeCharacterId).first();

    if (!characterRow) {
      throw new Error("Character not found.");
    }

    const characterProjectId = positiveId(
      characterRow.project_id,
      "character.projectId"
    );

    if (
      safeProjectId !== null &&
      safeProjectId !== characterProjectId
    ) {
      throw new Error(
        "Character does not belong to the requested project."
      );
    }

    safeProjectId = characterProjectId;
    character = pickFields(
      characterRow,
      CHARACTER_FIELDS
    );
  }

  const projectRow = await db.prepare(`
    SELECT *
    FROM projects
    WHERE id = ?
    LIMIT 1
  `).bind(safeProjectId).first();

  if (!projectRow) {
    throw new Error("Project not found.");
  }

  return {
    project: pickFields(projectRow, PROJECT_FIELDS),
    character
  };
}
