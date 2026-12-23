"use client";

import { useEffect, useSyncExternalStore } from "react";
import { recipeQueue } from "./recipe-queue";
import { recipeStore, type RecipeStoreState } from "./recipe-store";

const SERVER_STATE: RecipeStoreState = { recipes: null, ready: false };

export function useRecipes(): RecipeStoreState {
  return useSyncExternalStore(
    recipeStore.subscribe,
    recipeStore.getState,
    () => SERVER_STATE,
  );
}

/** Load the saved copy, then keep it fresh while the app is in use. */
export function useRecipeSync() {
  useEffect(() => {
    void recipeStore.load();
    const refresh = () => {
      void recipeQueue.flush();
      void recipeStore.refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
}
