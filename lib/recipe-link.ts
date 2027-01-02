/**
 * A recipe opened at a number of portions. It goes after the "#" because pages
 * saved for offline use are found by the rest of the address.
 */
export const recipeLink = (id: string, serves?: number | null) =>
  `/recipe/${id}${serves ? `#serves-${serves}` : ""}`;

export function servesFromHash(hash: string): number | null {
  const serves = Number(hash.match(/^#serves-(\d{1,2})$/)?.[1]);
  return serves > 0 ? serves : null;
}
