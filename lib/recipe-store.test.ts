import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecipeStore } from "./recipe-store";
import type { Recipe } from "./types";

const recipe = (id: string, title = id) =>
  ({ id, title, ingredients: [], pantry: [], steps: [] }) as unknown as Recipe;

function setup(saved: unknown) {
  const io = {
    written: [] as Recipe[][],
    answers: [] as (() => Promise<{ status: number; body: unknown }>)[],
  };
  const store = createRecipeStore({
    read: async () => saved,
    write: (recipes) => void io.written.push(recipes),
    fetch: () => io.answers.shift()!(),
  });
  const titles = () => store.getState().recipes?.map((r) => r.title) ?? null;
  return { io, store, titles };
}

const ok = (...recipes: Recipe[]) => async () => ({ status: 200, body: recipes });

test("shows the saved copy when offline or signed out", async () => {
  const { io, store, titles } = setup([recipe("a"), { broken: true }]);
  await store.load();
  assert.deepEqual(titles(), ["a"]);
  io.answers.push(
    async () => {
      throw new TypeError("offline");
    },
    async () => ({ status: 401, body: null }),
    async () => ({ status: 500, body: null }),
  );
  assert.equal(await store.refresh(), "failed");
  assert.equal(await store.refresh(), "signed-out");
  assert.equal(await store.refresh(), "failed");
  assert.deepEqual(titles(), ["a"]);
  assert.equal(io.written.length, 0);
});

test("the server's copy wins over the saved one, whichever comes first", async () => {
  const { io, store, titles } = setup([recipe("a", "old")]);
  io.answers.push(ok(recipe("a", "new")));
  await store.refresh();
  await store.load();
  assert.deepEqual(titles(), ["new"]);
  assert.equal(io.written.length, 1);
});

test("an answer from before a change is fetched again", async () => {
  const { io, store, titles } = setup([recipe("a", "old")]);
  await store.load();
  let release = () => {};
  io.answers.push(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ status: 200, body: [recipe("a", "old")] });
      }),
    ok(recipe("a", "edited"), recipe("b")),
  );
  const refreshing = store.refresh();
  store.patch("a", { title: "edited" });
  assert.deepEqual(titles(), ["edited"]);
  release();
  await refreshing;
  assert.deepEqual(titles(), ["edited", "b"]);
});

test("removes a deleted recipe straight away", async () => {
  const { io, store, titles } = setup([recipe("a"), recipe("b")]);
  await store.load();
  store.remove("a");
  assert.deepEqual(titles(), ["b"]);
  assert.deepEqual(io.written.at(-1)?.map((r) => r.id), ["b"]);
});

test("unsent changes stay on top of the saved and server copies", async () => {
  const { io, store, titles } = setup([recipe("a", "saved"), recipe("b")]);
  let unsent = [{ id: "a", change: { title: "mine" } }];
  store.setUnsent(() => unsent);
  await store.load();
  assert.deepEqual(titles(), ["mine", "b"]);
  io.answers.push(ok(recipe("a", "server"), recipe("b", "newer")));
  await store.refresh();
  assert.deepEqual(titles(), ["mine", "newer"]);
  // Once sent or refused, the server's version shows.
  unsent = [];
  io.answers.push(ok(recipe("a", "server"), recipe("b", "newer")));
  await store.refresh();
  assert.deepEqual(titles(), ["server", "newer"]);
});

test("a change sent during a refresh isn't undone by it", async () => {
  const { io, store, titles } = setup([recipe("a", "old")]);
  await store.load();
  let unsent = [{ id: "a", change: { title: "mine" } }];
  store.setUnsent(() => unsent);
  store.patch("a", { title: "mine" });
  io.answers.push(
    async () => {
      // The server read this just before taking the change.
      unsent = [];
      store.touch();
      return { status: 200, body: [recipe("a", "old")] };
    },
    ok(recipe("a", "mine")),
  );
  await store.refresh();
  assert.deepEqual(titles(), ["mine"]);
});
