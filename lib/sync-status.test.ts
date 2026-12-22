import assert from "node:assert/strict";
import { test } from "node:test";
import { INITIAL_SYNC_STATE, apiFetch, syncMessage, syncStatus, type SyncState } from "./sync-status";

const text = (change: Partial<SyncState>, slow = false) =>
  syncMessage({ ...INITIAL_SYNC_STATE, ...change }, slow)?.text ?? null;

test("says nothing when all is well, or a save is just under way", () => {
  assert.equal(text({}), null);
  assert.equal(text({ waiting: 2 }), null);
  assert.equal(text({ waiting: 2 }, true), "2 changes waiting to sync");
});

test("the most important thing wins", () => {
  const photos = { saved: 1, total: 9 };
  assert.equal(text({ offline: true }), "Offline · showing saved recipes");
  assert.equal(
    text({ offline: true, waiting: 1, signedOut: true, refused: 1, photos }),
    "Offline · 1 change waiting",
  );
  assert.equal(text({ signedOut: true, waiting: 3, refused: 1 }), "Signed out · 3 changes waiting");
  assert.equal(text({ refused: 2, photos }), "2 changes couldn’t be saved");
  assert.equal(text({ photos }), "Saving photos for offline");
});

test("goes by whether the server answers", async (t) => {
  let answer = async (): Promise<Response> => new Response(null, { status: 401 });
  t.mock.method(globalThis, "fetch", () => answer());
  await apiFetch("/x");
  assert.equal(syncStatus.getState().signedOut, true);
  answer = async () => {
    throw new TypeError("Failed to fetch");
  };
  await assert.rejects(apiFetch("/x"));
  assert.equal(syncStatus.getState().offline, true);
  answer = async () => new Response("{}", { status: 500 });
  await apiFetch("/x");
  assert.deepEqual(syncStatus.getState(), INITIAL_SYNC_STATE);
});

test("adds up the queues", () => {
  syncStatus.setQueueSize("a", 2);
  syncStatus.setQueueSize("b", 1);
  assert.equal(syncStatus.getState().waiting, 3);
  syncStatus.setQueueSize("a", 0);
  assert.equal(syncStatus.getState().waiting, 1);
});
