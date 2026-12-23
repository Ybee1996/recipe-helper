import { HttpError, OpQueue, opTimeout } from "./op-queue";
import { recipeStore } from "./recipe-store";
import { apiFetch, syncStatus } from "./sync-status";
import type { UserRecipeOverlay } from "./types";

/**
 * Favourites, pins, ratings and notes: small enough to save on the phone and
 * send later. If two people change the same one, the last to sync wins, field
 * by field. Full recipe edits need a connection instead (lib/save-overlay.ts).
 */
export type PersonalField = "favourite" | "pinned" | "rating" | "note";

export type PersonalChange = {
  [F in PersonalField]: {
    recipeId: string;
    field: F;
    value: NonNullable<UserRecipeOverlay[F]> | Extract<UserRecipeOverlay[F], null>;
  };
}[PersonalField];

export const RECIPE_QUEUE_KEY = "recipe-box-recipe-queue";

async function send({ recipeId, field, value }: PersonalChange): Promise<void> {
  const res = await apiFetch(`/api/user/${encodeURIComponent(recipeId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [field]: value }),
    signal: opTimeout(),
  });
  if (res.ok) {
    // A refresh already under way may have read the old value.
    recipeStore.touch();
    return;
  }
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  // Our own 404: the recipe has been deleted, so this can never be saved.
  const status = res.status === 404 && body?.error ? 422 : res.status;
  throw new HttpError(status, body?.error ?? "Could not save");
}

export const recipeQueue = new OpQueue<PersonalChange, void>({
  storageKey: RECIPE_QUEUE_KEY,
  send,
  onDrained: () => {},
  // Rating 3, then 4, then 5 is one change.
  replaces: (newer, older) =>
    newer.recipeId === older.recipeId && newer.field === older.field,
  onSize: (size) => syncStatus.setQueueSize(RECIPE_QUEUE_KEY, size),
  onRefused: () => {
    syncStatus.update({ refused: syncStatus.getState().refused + 1 });
    // Go back to what the server has.
    void recipeStore.invalidate();
  },
});

// What the server sends doesn't include changes it hasn't been sent.
recipeStore.setUnsent(() =>
  recipeQueue.pending().map(({ recipeId, field, value }) => ({
    id: recipeId,
    change: { [field]: value },
  })),
);

/** Show the change straight away; send it now or when back online. */
export function savePersonal(change: PersonalChange): void {
  recipeQueue.enqueue(change);
  recipeStore.patch(change.recipeId, { [change.field]: change.value });
}
