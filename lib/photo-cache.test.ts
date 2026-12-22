import assert from "node:assert/strict";
import { test } from "node:test";
import { photosToSave, pointerUrl } from "./photo-cache";

const A = "https://blob.example/a-display.jpg";
const A_FULL = "https://blob.example/a-original.jpg";
const B_FULL = "https://blob.example/b-original.jpg";

test("saves the lighter copy, which stands in for the full-size photo", () => {
  const { photos, pointers } = photosToSave([{ imageUrl: A, originalImageUrl: A_FULL }]);
  assert.deepEqual(photos, [A]);
  assert.deepEqual([...pointers], [[pointerUrl(A_FULL), A]]);
  assert.notEqual(pointerUrl(A_FULL), A_FULL);
});

test("saves the full-size photo when it is the only one", () => {
  const { photos, pointers } = photosToSave([{ imageUrl: null, originalImageUrl: B_FULL }]);
  assert.deepEqual(photos, [B_FULL]);
  assert.equal(pointers.size, 0);
});

test("skips recipes without a usable photo, and repeats", () => {
  const { photos } = photosToSave([
    {},
    { imageUrl: "" },
    { imageUrl: "not a url" },
    { imageUrl: "data:image/png;base64,AAAA" },
    { imageUrl: A, originalImageUrl: A },
    { imageUrl: A },
  ]);
  assert.deepEqual(photos, [A]);
});
