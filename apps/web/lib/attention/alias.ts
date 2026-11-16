// Decide which wording to remember as an alias when a line is fixed, and
// word what a match did. Pure.

import { countPhrase } from './plural';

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
  const alias = wordingToSend(remember, parsedItem);
  if (alias === null || alias === ingredientName.trim().toLowerCase()) return null;
  return alias;
}

/**
 * The wording to send to `match_ingredient_line` as `add_alias`, or null for
 * none. It is sent even when it is the ingredient's own name: the database
 * adds no alias then, but still matches the other lines with that wording.
 * Null when the person turned remembering off, the parser found no item, or
 * it is too long.
 */
export function wordingToSend(remember: boolean, parsedItem: string | null): string | null {
  if (!remember || parsedItem === null) return null;
  const wording = parsedItem.replace(/\s+/g, ' ').trim().toLowerCase();
  if (wording === '' || wording.length > ALIAS_MAX) return null;
  return wording;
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
 * What `match_ingredient_line` did: the wording, and how many other lines
 * with the same wording it matched too.
 */
export interface MatchOutcome {
  alias: AliasResult;
  alsoMatched: number;
}

/**
 * Read the database's answer, `{ alias, also_matched }`. It is the result of
 * `match_ingredient_line`, or the matching keys of `create_ingredient_for_line`.
 * Anything unexpected counts as nothing remembered and no other line matched.
 */
export function parseMatchOutcome(value: unknown): MatchOutcome {
  if (typeof value !== 'object' || value === null) return { alias: 'none', alsoMatched: 0 };
  const row = value as Record<string, unknown>;
  const count = row.also_matched;
  const alsoMatched = typeof count === 'number' && Number.isInteger(count) && count > 0 ? count : 0;
  return { alias: parseAliasResult(row.alias), alsoMatched };
}

/** "this and 1 other line", "this and 14 other lines". */
function thisAndOthers(alsoMatched: number): string {
  return `this and ${countPhrase(alsoMatched, 'other line')}`;
}

/** The message after "Match to ingredient", for example "Matched this and 14 other lines to salt." */
export function matchedMessage(ingredientName: string, alsoMatched: number): string {
  return alsoMatched > 0
    ? `Matched ${thisAndOthers(alsoMatched)} to ${ingredientName}.`
    : `Matched to ${ingredientName}.`;
}

/**
 * The message after "New ingredient". `typedName` is the name the person
 * entered, shown when it already existed.
 */
export function createdMessage(
  ingredientName: string,
  created: boolean,
  typedName: string,
  alsoMatched: number,
): string {
  const lines = alsoMatched > 0 ? thisAndOthers(alsoMatched) : null;
  if (created) {
    return `Added ${ingredientName} and matched ${lines ?? 'the line'} to it.`;
  }
  return lines === null
    ? `“${typedName}” already exists, so the line was matched to ${ingredientName}.`
    : `“${typedName}” already exists, so ${lines} were matched to ${ingredientName}.`;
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
