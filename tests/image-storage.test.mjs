
import assert from "node:assert/strict";

import {
  isImageStorageAvailable,
  storeGeneratedImage,
  deleteStoredImage
} from "../src/ai/image-storage.js";

function createFakeStorage() {
  const objects = new Map();

  return {
    objects,

    async put(key, value, options) {
      objects.set(key, {
        value,
        options
      });
    },

    async delete(key) {
      objects.delete(key);
    }
  };
}

async function runTests() {
  const storage = createFakeStorage();
  const image = new Uint8Array([1, 2, 3, 4]);

  // 1. Storage availability
  assert.equal(
    isImageStorageAvailable({
      IMAGE_STORAGE: storage
    }),
    true
  );

  assert.equal(isImageStorageAvailable({}), false);

  assert.equal(
    isImageStorageAvailable({
      IMAGE_STORAGE: {}
    }),
    false
  );

  assert.equal(
    isImageStorageAvailable({
      IMAGE_STORAGE: {
        put: "not-a-function"
      }
    }),
    false
  );

  // 2. Successful image storage
  const stored = await storeGeneratedImage({
    storage,
    key: "projects/project-1/image-1.png",
    image,
    contentType: "image/png",
    metadata: {
      projectId: "project-1",
      characterId: "character-1"
    }
  });

  assert.equal(stored.stored, true);
  assert.equal(stored.size, 4);
  assert.equal(stored.contentType, "image/png");

  const savedObject = storage.objects.get(
    "projects/project-1/image-1.png"
  );

  assert.ok(savedObject);

  assert.equal(
    savedObject.options.httpMetadata.contentType,
    "image/png"
  );

  assert.equal(
    savedObject.options.customMetadata.projectId,
    "project-1"
  );

  // 3. Default content type
  const defaultType = await storeGeneratedImage({
    storage,
    key: "images/default.png",
    image
  });

  assert.equal(defaultType.contentType, "image/png");

  // 4. Allowed content types
  for (const contentType of [
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/avif"
  ]) {
    const result = await storeGeneratedImage({
      storage,
      key: `images/test-${contentType.split("/")[1]}`,
      image,
      contentType
    });

    assert.equal(result.contentType, contentType);
  }

  // 5. Unsupported content type falls back to PNG
  const fallback = await storeGeneratedImage({
    storage,
    key: "images/fallback.png",
    image,
    contentType: "application/octet-stream"
  });

  assert.equal(fallback.contentType, "image/png");

  // 6. Invalid storage keys
  for (const key of [
    "",
    "/absolute/path.png",
    "../unsafe.png",
    "folder/../unsafe.png",
    "folder\\unsafe.png",
    "x".repeat(501)
  ]) {
    await assert.rejects(
      storeGeneratedImage({
        storage,
        key,
        image
      })
    );
  }

  // 7. Invalid image buffers
  for (const invalidImage of [
    null,
    undefined,
    [],
    new Uint8Array(0),
    "not-an-image"
  ]) {
    await assert.rejects(
      storeGeneratedImage({
        storage,
        key: "images/invalid.png",
        image: invalidImage
      })
    );
  }

  // 8. Invalid metadata
  await assert.rejects(
    storeGeneratedImage({
      storage,
      key: "images/invalid-metadata.png",
      image,
      metadata: null
    })
  );

  await assert.rejects(
    storeGeneratedImage({
      storage,
      key: "images/invalid-metadata-key.png",
      image,
      metadata: {
        "invalid key": "value"
      }
    })
  );

  await assert.rejects(
    storeGeneratedImage({
      storage,
      key: "images/invalid-metadata-value.png",
      image,
      metadata: {
        projectId: 123
      }
    })
  );

  // 9. Invalid storage
  await assert.rejects(
    storeGeneratedImage({
      storage: null,
      key: "images/no-storage.png",
      image
    })
  );

  await assert.rejects(
    storeGeneratedImage({
      storage: {
        put: "not-a-function"
      },
      key: "images/invalid-storage.png",
      image
    })
  );

  // 10. Storage write failure
  const failingWriteStorage = {
    async put() {
      throw new Error("Simulated storage write failure");
    }
  };

  await assert.rejects(
    storeGeneratedImage({
      storage: failingWriteStorage,
      key: "images/write-failure.png",
      image
    }),
    /Simulated storage write failure/
  );

  // 11. Successful image deletion
  const deleted = await deleteStoredImage({
    storage,
    key: "projects/project-1/image-1.png"
  });

  assert.equal(deleted.deleted, true);
  assert.equal(
    storage.objects.has("projects/project-1/image-1.png"),
    false
  );

  // 12. Delete unavailable
  const unavailable = await deleteStoredImage({
    storage: {
      put: async () => {}
    },
    key: "images/test.png"
  });

  assert.equal(unavailable.deleted, false);
  assert.equal(
    unavailable.reason,
    "storage_delete_unavailable"
  );

  // 13. Invalid deletion key
  await assert.rejects(
    deleteStoredImage({
      storage,
      key: "../unsafe.png"
    })
  );

  // 14. Storage deletion failure
  const failingDeleteStorage = {
    async delete() {
      throw new Error("Simulated storage deletion failure");
    }
  };

  await assert.rejects(
    deleteStoredImage({
      storage: failingDeleteStorage,
      key: "images/delete-failure.png"
    }),
    /Simulated storage deletion failure/
  );

  console.log("All image storage tests passed.");
}

runTests().catch((error) => {
  console.error("Image storage tests failed:");
  console.error(error);
  process.exitCode = 1;
});
