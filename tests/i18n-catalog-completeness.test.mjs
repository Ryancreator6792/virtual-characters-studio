
import test from "node:test";
import assert from "node:assert/strict";

import {
  getMessages,
  getAvailableLanguages
} from "../src/i18n/index.js";

function collectMessageKeys(value, prefix = "") {
  const keys = [];

  for (const [key, entry] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;

    if (
      entry &&
      typeof entry === "object" &&
      !Array.isArray(entry)
    ) {
      keys.push(...collectMessageKeys(entry, path));
      continue;
    }

    keys.push(path);
  }

  return keys.sort();
}

function getMessageValue(catalog, path) {
  return path.split(".").reduce(
    (current, key) => current?.[key],
    catalog
  );
}

test("Every supported language has the same translation keys as English", () => {
  const english = getMessages("en");
  const englishKeys = collectMessageKeys(english);

  const languages = getAvailableLanguages();

  assert.equal(languages.length, 10);

  for (const language of languages) {
    const catalog = getMessages(language.code);
    const localizedKeys = collectMessageKeys(catalog);

    assert.deepEqual(
      localizedKeys,
      englishKeys,
      `Translation keys do not match for ${language.code}`
    );
  }
});

test("Every translation value is a non-empty string", () => {
  const languages = getAvailableLanguages();

  for (const language of languages) {
    const catalog = getMessages(language.code);
    const keys = collectMessageKeys(catalog);

    for (const key of keys) {
      const value = getMessageValue(catalog, key);

      assert.equal(
        typeof value,
        "string",
        `Invalid translation type: ${language.code}.${key}`
      );

      assert.ok(
        value.trim().length > 0,
        `Empty translation: ${language.code}.${key}`
      );
    }
  }
});

test("Every language provides the essential application messages", () => {
  const languages = getAvailableLanguages();

  const requiredKeys = [
    "app.name",
    "app.tagline",
    "common.save",
    "common.cancel",
    "navigation.dashboard",
    "navigation.characters",
    "characters.create",
    "characters.contentLanguage",
    "safety.noPaidServices",
    "safety.approvalRequired"
  ];

  for (const language of languages) {
    const catalog = getMessages(language.code);

    for (const key of requiredKeys) {
      const value = getMessageValue(catalog, key);

      assert.ok(
        typeof value === "string" && value.trim(),
        `Missing essential message: ${language.code}.${key}`
      );
    }
  }
});

console.log("Internationalization catalog completeness tests passed.");
console.log("All ten languages have matching translation keys.");
console.log("No empty translation values were found.");
console.log("Essential application messages are available.");
