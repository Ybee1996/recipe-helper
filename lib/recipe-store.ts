import { readLocal, writeLocal } from "./local-db";
import { opTimeout } from "./op-queue";
import { apiFetch } from "./sync-status";
import type { Recipe } from "./types";

/**
 * Every recipe, shared by all screens: the copy saved on this phone first,
 * then the server's.
 */
export type RecipeStoreState = {
  /** null until there is something to show. */
  recipes: Recipe[] | null;
  /** The saved copy has been looked for (found or not). */
  ready: boolean;
};

export type RefreshResult = "ok" | "signed-out" | "failed";

type StoreIO = {
  read: () => Promise<unknown>;
  write: (recipes: Recipe[]) => void;
  /** Throws when offline. */
  fetch: () => Promise<{ status: number; body: unknown }>;
};

function parseRecipes(value: unknown): Recipe[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (r: Partial<Recipe> | null): r is Recipe =>
      Boolean(r) &&
      typeof r?.id === "string" &&
      typeof r.title === "string" &&
      Array.isArray(r.ingredients) &&
      Array.isArray(r.pantry) &&
      Array.isArray(r.steps),
  );
}

export function createRecipeStore(io: StoreIO) {
  let state: RecipeStoreState = { recipes: null, ready: false };
  const listeners = new Set<() => void>();
  let loading: Promise<void> | null = null;
  /** Goes up with every local change, to spot answers that predate it. */
  let version = 0;
  let inFlight: { version: number; result: Promise<RefreshResult> } | null = null;

  function set(next: Partial<RecipeStoreState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  function setRecipes(recipes: Recipe[]) {
    // Keep the same array when nothing changed, so screens don't re-render.
    if (JSON.stringify(recipes) === JSON.stringify(state.recipes)) return;
    set({ recipes });
    io.write(recipes);
  }

  function load(): Promise<void> {
    loading ??= io.read().then((saved) => {
      // The server may have answered first.
      set({ recipes: state.recipes ?? parseRecipes(saved), ready: true });
    });
    return loading;
  }

  async function fetchLatest(): Promise<RefreshResult> {
    for (;;) {
      const startedAt = version;
      try {
        const { status, body } = await io.fetch();
        if (status === 401) return "signed-out";
        const recipes = status === 200 ? parseRecipes(body) : null;
        if (!recipes) return "failed";
        // Something was saved meanwhile; this answer may not include it.
        if (startedAt !== version) continue;
        setRecipes(recipes);
        return "ok";
      } catch {
        return "failed";
      }
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    /** Get the latest from the server. Never rejects. */
    refresh(): Promise<RefreshResult> {
      if (inFlight?.version === version) return inFlight.result;
      const result: Promise<RefreshResult> = fetchLatest().finally(() => {
        if (inFlight?.result === result) inFlight = null;
      });
      inFlight = { version, result };
      return result;
    },
    /** Something changed on the server that the store can't work out itself. */
    invalidate(): Promise<RefreshResult> {
      version++;
      return this.refresh();
    },
    /** Reflect a change the server has just accepted. */
    patch(id: string, change: Partial<Recipe>) {
      version++;
      if (!state.recipes) return;
      setRecipes(state.recipes.map((r) => (r.id === id ? { ...r, ...change } : r)));
    },
    remove(id: string) {
      version++;
      if (!state.recipes) return;
      setRecipes(state.recipes.filter((r) => r.id !== id));
    },
  };
}

export const recipeStore = createRecipeStore({
  read: () => readLocal("recipes"),
  write: (recipes) => void writeLocal("recipes", recipes),
  fetch: async () => {
    const res = await apiFetch("/api/recipes", { cache: "no-store", signal: opTimeout() });
    return { status: res.status, body: res.ok ? await res.json() : null };
  },
});
