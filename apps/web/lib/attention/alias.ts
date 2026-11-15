// Decide which wording to remember as an alias when a line is fixed. Pure.

/** Longest alias we add. A longer one is more likely a sentence than a name. */
export const ALIAS_MAX = 100;

/**
 * The alias to add for a line, or null for none. It is the item the parser
 * read, so the next recipe that words an ingredient the same way matches by
 * itself. Nothing is added when the person turned it off, the parser found
 * no item, the item is the ingredient's own name, or it is too long.
 */
export function aliasToRemember(
  remember: boolean,
  parsedItem: string | null,
  ingredientName: string,
): string | null {
  if (!remember || parsedItem === null) return null;
  const alias = parsedItem.replace(/\s+/g, ' ').trim().toLowerCase();
  if (alias === '' || alias.length > ALIAS_MAX) return null;
  if (alias === ingredientName.trim().toLowerCase()) return null;
  return alias;
}
