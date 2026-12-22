"use client";

import { OFFLINE_MESSAGE, onlineFetch } from "@/lib/online-fetch";
import { recipeQueue } from "@/lib/recipe-queue";
import { recipeStore } from "@/lib/recipe-store";
import type { UserRecipeOverlay } from "@/lib/types";

/** Save a full recipe edit. Needs a connection. */
export async function saveOverlay(
  recipeId: string,
  patch: UserRecipeOverlay,
): Promise<UserRecipeOverlay> {
  // An older note still waiting must not be sent after this and replace it.
  await recipeQueue.flush();
  if (recipeQueue.pending().some((change) => change.recipeId === recipeId)) {
    throw new Error(OFFLINE_MESSAGE);
  }
  const res = await onlineFetch(`/api/user/${recipeId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || "Could not save");
  }
  const overlay = (await res.json()) as UserRecipeOverlay;
  recipeStore.patch(recipeId, patch);
  return overlay;
}
