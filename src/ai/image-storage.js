
const DEFAULT_CONTENT_TYPE = "image/png";

const ALLOWED_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif"
]);

function validateStorage(storage) {
  if (
    !storage ||
    typeof storage.put !== "function"
  ) {
    throw new Error("Image storage is not configured.");
  }

  return storage;
}

function validateStorageKey(key) {
  if (typeof key !== "string") {
    throw new Error("A valid image storage key is required.");
  }

  const safeKey = key.trim();

  if (
    !safeKey ||
    safeKey.startsWith("/") ||
    safeKey.includes("..") ||
    safeKey.includes("\\") ||
    safeKey.length > 500
  ) {
    throw new Error("A valid image storage key is required.");
  }

  return safeKey;
}

function validateImage(image) {
  if (
    !(image instanceof Uint8Array) ||
    image.length === 0
  ) {
    throw new Error("A non-empty image buffer is required.");
  }

  return image;
}

function normalizeContentType(value) {
  if (typeof value !== "string") {
    return DEFAULT_CONTENT_TYPE;
  }

  const normalized = value.toLowerCase();

  return ALLOWED_CONTENT_TYPES.has(normalized)
    ? normalized
    : DEFAULT_CONTENT_TYPE;
}

function normalizeMetadata(metadata = {}) {
  if (
    !metadata ||
    typeof metadata !== "object" ||
    Array.isArray(metadata)
  ) {
    throw new Error("Image metadata must be an object.");
  }

  const normalized = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (
      !/^[a-zA-Z0-9_-]{1,100}$/.test(key)
    ) {
      throw new Error("Invalid image metadata key.");
    }

    if (
      typeof value !== "string" ||
      value.length > 500
    ) {
      throw new Error("Invalid image metadata value.");
    }

    normalized[key] = value;
  }

  return normalized;
}

export function isImageStorageAvailable(env) {
  return Boolean(
    env &&
    env.IMAGE_STORAGE &&
    typeof env.IMAGE_STORAGE.put === "function"
  );
}

export async function storeGeneratedImage({
  storage,
  key,
  image,
  contentType,
  metadata = {}
}) {
  const bucket = validateStorage(storage);
  const safeKey = validateStorageKey(key);
  const safeImage = validateImage(image);
  const safeContentType = normalizeContentType(contentType);
  const safeMetadata = normalizeMetadata(metadata);

  await bucket.put(
    safeKey,
    safeImage,
    {
      httpMetadata: {
        contentType: safeContentType
      },
      customMetadata: safeMetadata
    }
  );

  return {
    key: safeKey,
    contentType: safeContentType,
    size: safeImage.length,
    stored: true
  };
}

export async function deleteStoredImage({
  storage,
  key
}) {
  if (
    !storage ||
    typeof storage.delete !== "function"
  ) {
    return {
      deleted: false,
      reason: "storage_delete_unavailable"
    };
  }

  const safeKey = validateStorageKey(key);

  await storage.delete(safeKey);

  return {
    deleted: true,
    key: safeKey
  };
}
