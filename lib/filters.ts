import type { DietaryFilter, Ingredient, Recipe, SearchFilters } from "./types";
import { qtyToBaseServings, scaledQtyForServings } from "./scale-qty";

export function matchesDietary(recipe: Recipe, dietary: DietaryFilter): boolean {
  switch (dietary) {
    case "high_protein":
      return recipe.highProtein || (recipe.nutrition?.protein_g ?? 0) >= 30;
    case "dairy_free":
      return !recipe.allergens.includes("milk");
    case "gluten_free":
      return !recipe.allergens.includes("gluten");
    case "nut_free":
      return (
        !recipe.allergens.includes("peanut") &&
        !recipe.allergens.includes("tree_nut")
      );
    default:
      return true;
  }
}

export function applyFilters(
  recipes: Recipe[],
  filters: Pick<SearchFilters, "proteins" | "dietary" | "avoidAllergens">,
): Recipe[] {
  return recipes.filter((recipe) => {
    if (filters.proteins.length && !filters.proteins.includes(recipe.protein)) {
      return false;
    }
    if (
      filters.avoidAllergens?.length &&
      filters.avoidAllergens.some((allergen) =>
        recipe.allergens.includes(allergen),
      )
    ) {
      return false;
    }
    return filters.dietary.every((d) => matchesDietary(recipe, d));
  });
}

export function qtyForServings(
  ingredient: { qty2: string; qty3?: string; qty4?: string },
  servings: 2 | 3 | 4,
): string {
  if (servings === 3) return ingredient.qty3 ?? ingredient.qty2;
  if (servings === 4) return ingredient.qty4 ?? ingredient.qty2;
  return ingredient.qty2;
}

export function setQtyForServings(
  ingredient: Ingredient,
  servings: 2 | 3 | 4,
  value: string,
): Ingredient {
  if (servings === 2) return { ...ingredient, qty2: value };
  if (servings === 3) return { ...ingredient, qty3: value };
  return { ...ingredient, qty4: value };
}

export function displayQty(
  ingredient: Ingredient,
  servings: number,
  baseServings?: number,
): string {
  if (baseServings != null) {
    return scaledQtyForServings(ingredient.qty2, baseServings, servings);
  }
  // Cards print amounts for 2, 3 and 4; a plan can ask for others.
  if (servings < 2 || servings > 4) return scaledQtyForServings(ingredient.qty2, 2, servings);
  return qtyForServings(ingredient, servings as 2 | 3 | 4);
}

export function setDisplayQty(
  ingredient: Ingredient,
  servings: number,
  value: string,
  baseServings?: number,
): Ingredient {
  if (baseServings != null) {
    return {
      ...ingredient,
      qty2: qtyToBaseServings(value, baseServings, servings),
    };
  }
  return setQtyForServings(ingredient, servings as 2 | 3 | 4, value);
}
