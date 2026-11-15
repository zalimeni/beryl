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

/**
 * What the database did with the wording, as `match_ingredient_line` reports
 * it: nothing to remember, added, already on this ingredient, or already on
 * another ingredient (so it was left alone).
 */
export const ALIAS_RESULTS = ['none', 'added', 'kept', 'taken'] as const;
export type AliasResult = (typeof ALIAS_RESULTS)[number];

/** Read the database's answer. Anything unexpected counts as nothing remembered. */
export function parseAliasResult(value: unknown): AliasResult {
  return (ALIAS_RESULTS as readonly unknown[]).includes(value) ? (value as AliasResult) : 'none';
}

/**
 * One short sentence about the wording, to follow the match message, or an
 * empty string when there is nothing to say.
 */
export function aliasSentence(result: AliasResult, alias: string | null): string {
  if (alias === null) return '';
  switch (result) {
    case 'added':
      return `Remembered “${alias}”.`;
    case 'kept':
      return `“${alias}” was already remembered.`;
    case 'taken':
      return `“${alias}” was not remembered, because it already points to another ingredient.`;
    case 'none':
      return '';
  }
}

/** Join a message and the wording sentence. */
export function withAliasSentence(
  message: string,
  result: AliasResult,
  alias: string | null,
): string {
  const sentence = aliasSentence(result, alias);
  return sentence === '' ? message : `${message} ${sentence}`;
}
