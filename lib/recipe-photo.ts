import { focusPosition } from "./image-focus";
import type { Recipe } from "./types";

type PhotoFields = Pick<Recipe, "imageUrl" | "originalImageUrl" | "imageFocus">;

export function recipePhotoUrl(
  recipe: Pick<Recipe, "imageUrl" | "originalImageUrl">,
): string | null {
  return recipe.imageUrl || recipe.originalImageUrl || null;
}

export type RecipePhoto = {
  src: string;
  /** CSS object-position; undefined means centre. */
  objectPosition?: string;
  /**
   * True when the photo has a focal point: `src` is the whole, uncropped photo
   * and every slot fills its own shape around the focus. False for older
   * photos, where `imageUrl` is a baked 16:9 crop.
   */
  focused: boolean;
};

/**
 * Which file to show for a display slot.
 * - "thumb": small squares (lists, calendar).
 * - "card": 16:9 gallery cards.
 * - "hero": the large photo on the recipe page.
 *
 * Photos with a focus have two files: `imageUrl` is a lighter display copy
 * (~1280px) and `originalImageUrl` the sharp master (~2048px), used only
 * where the photo is shown large.
 */
export function recipePhoto(
  recipe: PhotoFields,
  slot: "thumb" | "card" | "hero",
): RecipePhoto | null {
  const { imageUrl, originalImageUrl, imageFocus } = recipe;
  if (imageFocus) {
    const src =
      slot === "hero"
        ? originalImageUrl || imageUrl
        : imageUrl || originalImageUrl;
    return src
      ? { src, objectPosition: focusPosition(imageFocus), focused: true }
      : null;
  }
  // Older photos: keep what each slot showed before focus points existed.
  const src =
    slot === "thumb"
      ? originalImageUrl || imageUrl
      : imageUrl || originalImageUrl;
  return src ? { src, focused: false } : null;
}
