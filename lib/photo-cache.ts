import { syncStatus } from "./sync-status";
import type { Recipe } from "./types";

/**
 * Recipe photos saved on this phone. The page fills the cache here; the
 * service worker (app/sw.ts) answers image requests from it.
 *
 * Only the lighter copy of each photo is saved. For the full-size one there is
 * a small pointer to that copy, so it can stand in when offline.
 */
export const PHOTO_CACHE = "recipe-photos";

const POINTER_PARAM = "offline-copy";
const DOWNLOADS_AT_ONCE = 3;
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** One or two new photos take a moment; only show progress for more. */
const SHOW_PROGRESS_FROM = 3;
const SHOW_DONE_MS = 5000;

export function pointerUrl(url: string): string {
  const pointer = new URL(url);
  pointer.searchParams.set(POINTER_PARAM, "1");
  return pointer.href;
}

type PhotoUrls = Pick<Recipe, "imageUrl" | "originalImageUrl">;

function webUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Photos to save, and which saved photo stands in for each full-size one. */
export function photosToSave(recipes: readonly PhotoUrls[]): {
  photos: string[];
  pointers: Map<string, string>;
} {
  const photos = new Set<string>();
  const pointers = new Map<string, string>();
  for (const recipe of recipes) {
    const display = webUrl(recipe.imageUrl);
    const original = webUrl(recipe.originalImageUrl);
    const saved = display ?? original;
    if (!saved) continue;
    photos.add(saved);
    if (original && original !== saved) pointers.set(pointerUrl(original), saved);
  }
  return { photos: [...photos], pointers };
}

let wanted: readonly PhotoUrls[] | null = null;
let running = false;
/** Goes up on sign-out, so downloads under way don't refill the cache. */
let generation = 0;

/** Save new photos and drop ones no recipe uses. Safe to call often. */
export async function savePhotos(recipes: readonly PhotoUrls[]): Promise<void> {
  if (typeof caches === "undefined") return;
  wanted = recipes;
  // A run in progress picks up the newer list when it finishes.
  if (running) return;
  running = true;
  try {
    while (wanted) {
      const next = wanted;
      wanted = null;
      await savePhotosOnce(next, generation);
    }
  } catch {
    // Out of space, or storage unavailable: photos still work online.
  } finally {
    running = false;
  }
}

async function savePhotosOnce(recipes: readonly PhotoUrls[], startedIn: number) {
  const { photos, pointers } = photosToSave(recipes);
  const cache = await caches.open(PHOTO_CACHE);
  const saved = new Set((await cache.keys()).map((request) => request.url));

  const keep = new Set([...photos, ...pointers.keys()]);
  await Promise.all([...saved].filter((url) => !keep.has(url)).map((url) => cache.delete(url)));
  for (const [pointer, target] of pointers) {
    if (startedIn !== generation) return;
    if (!saved.has(pointer)) await cache.put(pointer, new Response(target));
  }

  const missing = photos.filter((url) => !saved.has(url));
  const total = photos.length;
  let savedCount = total - missing.length;
  const show = missing.length >= SHOW_PROGRESS_FROM && navigator.onLine;
  if (show) syncStatus.update({ photos: { saved: savedCount, total } });
  async function download() {
    for (let url = missing.shift(); url; url = missing.shift()) {
      if (startedIn !== generation || !navigator.onLine) return;
      let response: Response;
      try {
        response = await fetch(url, {
          credentials: "omit",
          signal: AbortSignal.timeout?.(DOWNLOAD_TIMEOUT_MS),
        });
      } catch {
        // Tried again next time the app is opened or reconnects.
        continue;
      }
      if (!response.ok || startedIn !== generation) continue;
      await cache.put(url, response);
      savedCount++;
      if (show) syncStatus.update({ photos: { saved: savedCount, total } });
    }
  }
  try {
    await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, download));
  } finally {
    if (show) {
      const done = savedCount === total && startedIn === generation;
      syncStatus.update({ photos: done ? "done" : null });
      if (done) {
        setTimeout(() => {
          if (syncStatus.getState().photos === "done") syncStatus.update({ photos: null });
        }, SHOW_DONE_MS);
      }
    }
  }
}

export async function clearPhotos(): Promise<void> {
  generation++;
  wanted = null;
  if (typeof caches !== "undefined") await caches.delete(PHOTO_CACHE).catch(() => false);
}
