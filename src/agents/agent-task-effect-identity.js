const MAX_OPERATION_KEY_LENGTH = 256;
const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function requiredText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required.`);
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new Error(`${field} exceeds the maximum length.`);
  }
  return normalized;
}

function canonicalize(value, ancestors = new Set()) {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Provider request numbers must be finite.");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value !== "object") {
    throw new Error("Provider request must contain only JSON-compatible values.");
  }
  if (ancestors.has(value)) throw new Error("Provider request must not contain circular references.");
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new Error("Provider request objects must be plain objects.");
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const items = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          throw new Error("Provider request arrays must not contain sparse entries.");
        }
        items.push(canonicalize(value[index], ancestors));
      }
      return `[${items.join(",")}]`;
    }

    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key !== "string")) {
      throw new Error("Provider request objects must not contain symbol keys.");
    }
    const normalizedKeys = keys.sort();
    const entries = [];
    for (const key of normalizedKeys) {
      if (FORBIDDEN_KEYS.has(key)) throw new Error("Provider request contains a forbidden object key.");
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new Error("Provider request properties must be enumerable data properties.");
      }
      entries.push(`${JSON.stringify(key)}:${canonicalize(descriptor.value, ancestors)}`);
    }
    return `{${entries.join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

function bytesToHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Creates deterministic, non-secret identity for one logical provider effect.
 * The caller must pass the exact non-secret request identity used by the adapter.
 */
export async function createAgentTaskProviderEffectIdentity({
  taskId,
  stage,
  purpose,
  request,
  cryptoProvider = globalThis.crypto
} = {}) {
  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    throw new Error("taskId must be a positive safe integer.");
  }
  const safeStage = requiredText(stage, "stage", 80);
  const safePurpose = requiredText(purpose, "purpose", 80);
  const operationKey = `v1:${taskId}:${safeStage.length}:${safeStage}:${safePurpose.length}:${safePurpose}`;
  if (operationKey.length > MAX_OPERATION_KEY_LENGTH) {
    throw new Error("Derived operation key exceeds the journal limit.");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("A Web Crypto SHA-256 implementation is required.");
  }

  const canonicalRequest = canonicalize(request);
  const digest = await cryptoProvider.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalRequest)
  );
  return {
    operationKey,
    requestFingerprint: bytesToHex(new Uint8Array(digest))
  };
}
