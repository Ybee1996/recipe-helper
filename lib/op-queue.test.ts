import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCalendarOpLocally, type CalendarEntry } from "./calendar";
import { HttpError, OpQueue } from "./op-queue";

type Op = { n: number };

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

function setup(storage = fakeStorage()) {
  const state = {
    fail: null as ((op: Op) => Error | null) | null,
    sent: [] as number[],
    drained: [] as number[],
    now: 0,
  };
  const create = () =>
    new OpQueue<Op, number>({
      storageKey: "q",
      storage: () => storage,
      now: () => state.now,
      send: async (op) => {
        await Promise.resolve();
        const error = state.fail?.(op);
        if (error) throw error;
        state.sent.push(op.n);
        return op.n;
      },
      onDrained: (n) => state.drained.push(n),
    });
  return { state, create };
}

const offline = () => new TypeError("Failed to fetch");
const ns = (queue: OpQueue<Op, number>) => queue.pending().map((op) => op.n);

test("sends in order and reports only the last answer", async () => {
  const { state, create } = setup();
  const queue = create();
  for (const n of [1, 2, 3]) queue.enqueue({ n });
  await queue.flush();
  assert.deepEqual(state.sent, [1, 2, 3]);
  assert.deepEqual(state.drained, [3]);
  assert.equal(queue.size, 0);
});

test("offline changes survive the app closing", async () => {
  const { state, create } = setup();
  state.fail = offline;
  const before = create();
  for (const n of [1, 2, 3]) before.enqueue({ n });
  await before.flush();

  state.fail = null;
  const after = create();
  assert.deepEqual(ns(after), [1, 2, 3]);
  await after.flush();
  assert.deepEqual(state.sent, [1, 2, 3]);
});

test("a failure partway keeps everything behind it, in order", async () => {
  const { state, create } = setup();
  state.fail = offline;
  const queue = create();
  for (const n of [1, 2, 3, 4]) queue.enqueue({ n });
  await queue.flush();
  state.fail = (op) => (op.n === 2 ? offline() : null);
  await queue.flush();
  assert.deepEqual(state.sent, [1]);
  assert.deepEqual(ns(queue), [2, 3, 4]);
  assert.deepEqual(state.drained, []);

  state.fail = null;
  queue.enqueue({ n: 5 });
  await queue.flush();
  assert.deepEqual(state.sent, [1, 2, 3, 4, 5]);
});

test("a change made while sending goes out too", async () => {
  const { state, create } = setup();
  const queue = create();
  queue.enqueue({ n: 1 });
  await Promise.resolve();
  queue.enqueue({ n: 2 });
  await queue.flush();
  assert.deepEqual(state.sent, [1, 2]);
});

test("being signed out keeps changes; an invalid one is dropped", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { state, create } = setup();
  const queue = create();
  state.fail = () => new HttpError(401, "signed out");
  queue.enqueue({ n: 1 });
  queue.enqueue({ n: 2 });
  await queue.flush();
  assert.deepEqual(ns(queue), [1, 2]);

  state.fail = (op) => (op.n === 1 ? new HttpError(400, "invalid") : null);
  await queue.flush();
  assert.deepEqual(state.sent, [2]);
  assert.equal(queue.size, 0);
});

test("server errors are retried, but not for ever", async (t) => {
  t.mock.method(console, "warn", () => {});
  const { state, create } = setup();
  const queue = create();
  state.fail = (op) => (op.n === 1 ? new HttpError(500, "crash") : null);
  queue.enqueue({ n: 1 });
  queue.enqueue({ n: 2 });
  for (let i = 0; i < 30; i++) await queue.flush();
  assert.deepEqual(ns(queue), [1, 2]);
  state.now = 25 * 60 * 60 * 1000;
  await queue.flush();
  assert.deepEqual(state.sent, [2]);
});

test("a newer change replaces the one it makes pointless, even mid-send", async () => {
  const storage = fakeStorage();
  const sent: string[] = [];
  let release = () => {};
  const queue = new OpQueue<{ key: string; value: number }, void>({
    storageKey: "q",
    storage: () => storage,
    replaces: (newer, older) => newer.key === older.key,
    send: async ({ key, value }) => {
      if (value === 1) await new Promise<void>((resolve) => (release = resolve));
      sent.push(`${key}${value}`);
    },
    onDrained: () => {},
  });
  queue.enqueue({ key: "a", value: 1 });
  await new Promise((resolve) => setImmediate(resolve));
  queue.enqueue({ key: "b", value: 5 });
  queue.enqueue({ key: "a", value: 2 });
  queue.enqueue({ key: "a", value: 3 });
  assert.equal(queue.size, 2);
  release();
  await queue.flush();
  assert.deepEqual(sent, ["a1", "b5", "a3"]);
  assert.equal(queue.size, 0);
});

test("still works when storage is unavailable", async () => {
  const { state, create } = setup({
    getItem: () => null,
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  });
  const queue = create();
  queue.enqueue({ n: 1 });
  queue.enqueue({ n: 2 });
  await queue.flush();
  assert.deepEqual(state.sent, [1, 2]);
  assert.equal(queue.size, 0);
});

test("unsent calendar changes show on top of the server's calendar", () => {
  const entry = (id: string, recipeId: string, cookDate: string): CalendarEntry => ({
    id,
    recipeId,
    cookDate,
    title: recipeId,
  });
  const remote = [entry("a", "pie", "2026-01-01"), entry("b", "pie", "2026-02-01")];
  const added = applyCalendarOpLocally(remote, {
    op: "add",
    entry: entry("c", "stew", "2026-02-02"),
  });
  assert.deepEqual(added.map((e) => e.id), ["a", "b", "c"]);
  // The server allows one entry per recipe and day.
  assert.equal(
    applyCalendarOpLocally(remote, { op: "add", entry: entry("d", "pie", "2026-01-01") }),
    remote,
  );
  const upcoming = applyCalendarOpLocally(added, {
    op: "removeUpcomingByRecipe",
    recipeId: "pie",
    today: "2026-01-15",
  });
  assert.deepEqual(upcoming.map((e) => e.id), ["a", "c"]);
  assert.deepEqual(
    applyCalendarOpLocally(upcoming, { op: "remove", ids: ["a"] }).map((e) => e.id),
    ["c"],
  );
});
