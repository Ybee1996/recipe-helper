import type { PricedIngredient, Quality } from "./basket";

/** Choices of how food is produced, each for the foods it makes sense for. */
export const STANDARDS = [
  { id: "free_range", label: "Free range meat and eggs", quality: "free_range", group: "animal" },
  { id: "organic_animal", label: "Organic meat, dairy and eggs", quality: "organic", group: "animal" },
  { id: "organic_veg", label: "Organic fruit and veg", quality: "organic", group: "veg" },
] as const satisfies readonly { id: string; label: string; quality: Quality; group: string }[];

export type Standard = (typeof STANDARDS)[number]["id"];

export const QUALITY_WORD: Record<Quality, string> = { free_range: "Free range", organic: "Organic" };

/** "Chicken breast" → "Free range chicken breast". */
export const withQuality = (name: string, quality: Quality | undefined) =>
  quality ? `${QUALITY_WORD[quality]} ${name.charAt(0).toLowerCase()}${name.slice(1)}` : name;

/** Whether a product's name says it meets a standard. */
export function meets(product: string, quality: Quality): boolean {
  const organic = /\borganic\b/i.test(product);
  // Organic meat and eggs have to be free range too. "FR" is Waitrose's shorthand.
  return quality === "organic" ? organic : organic || /\bfree[- ]range\b|\bFR\b/i.test(product);
}

/** Swap in the versions asked for, strictest first, and say where there are none. */
export function applyStandards(
  list: readonly PricedIngredient[],
  chosen: readonly Standard[],
): PricedIngredient[] {
  if (!chosen.length) return [...list];
  const wanted = STANDARDS.filter(({ id }) => chosen.includes(id)).sort(
    (a, b) => Number(b.quality === "organic") - Number(a.quality === "organic"),
  );
  return list.map((ingredient) => {
    const asked = wanted.filter(
      ({ quality, group }) => group === ingredient.group && ingredient.better && quality in ingredient.better,
    );
    if (!asked.length) return ingredient;
    const { estimate: _, ...rest } = ingredient;
    for (const { quality } of asked) {
      const version = ingredient.better![quality];
      if (version) return { ...rest, ...version, standard: quality };
    }
    // No organic version anywhere: free range is the nearest thing to it.
    const nearest = ingredient.better!.free_range;
    return nearest
      ? { ...rest, ...nearest, standard: "free_range" as const, unmet: asked[0].quality }
      : { ...ingredient, unmet: asked[0].quality };
  });
}
