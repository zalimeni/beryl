// GENERATED from packages/core/src/add-recipes/draft.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Turn a recipe read from a page or a caption into what the recipes save
// function stores. Pure.
//
// The limits are the recipe editor's (apps/web/lib/recipes/validate.ts), so
// a shared recipe is held to the same rules as a typed one. The database
// function checks them again. Every field is untrusted text from a web page
// or the clipboard: it is only ever stored as data.

import { matchLineItem, type CatalogIndex } from './match.ts';
import { parseIngredientBlock } from './parse.ts';
import { toRecipeIngredientRows, type RecipeIngredientRow } from './rows.ts';
import { splitSteps } from './split-steps.ts';

export const DRAFT_LIMITS = {
  title: 200,
  sourceName: 200,
  sourceUrl: 2000,
  ingredientsText: 20_000,
  ingredientLines: 300,
  stepsText: 20_000,
  steps: 1000,
  servings: 1000,
  minutes: 10_080,
} as const;

/** A recipe as read, before the limits. */
export interface RecipeDraft {
  title: string;
  sourceName: string | null;
  sourceUrl: string | null;
  servings: number | null;
  activeMinutes: number | null;
  ingredients: readonly string[];
  steps: readonly string[];
}

/** The recipe object for `recipes_save_recipe`. Status and review are set by the database. */
export interface RecipesPayload {
  title: string;
  source_name: string | null;
  source_url: string | null;
  servings: number | null;
  active_minutes: number | null;
  steps: string[];
}

export type DraftCheck =
  | { readonly ok: true; readonly recipe: RecipesPayload; readonly ingredientsText: string }
  | { readonly ok: false };

/**
 * A fingerprint of the recipe fields read from a page: title, source name,
 * servings, active time, steps, and ingredient text. The address is left out.
 * Two reads of an unchanged page give the same value. Lowercase hex SHA-256.
 */
export async function recipeReadingHash(
  recipe: RecipesPayload,
  ingredientsText: string,
): Promise<string> {
  const fields = [
    recipe.title,
    recipe.source_name,
    recipe.servings,
    recipe.active_minutes,
    recipe.steps,
    ingredientsText,
  ];
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(fields)),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function optionalText(value: string | null, max: number): string | null {
  const text = value?.trim() ?? '';
  if (text === '') return null;
  return text.length > max ? null : text;
}

function wholeNumber(value: number | null, min: number, max: number): number | null {
  if (value === null || !Number.isInteger(value)) return null;
  return value >= min && value <= max ? value : null;
}

function httpAddress(value: string | null): string | null {
  const text = optionalText(value, DRAFT_LIMITS.sourceUrl);
  if (text === null) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? text : null;
  } catch {
    return null;
  }
}

/** A run of white space that holds a line break becomes one space. Linear. */
function foldLineBreaks(step: string): string {
  return step.replace(/\s+/g, (run) => (/[\r\n]/.test(run) ? ' ' : run)).trim();
}

/**
 * Apply the editor's limits. A title that is blank or too long, or
 * ingredients or steps over the limits, refuse the draft, as the editor
 * would. Every limit the SQL function repeats is checked here too, so a
 * refused save does not reach the database. A bad optional field is left
 * empty instead.
 */
export function checkDraft(draft: RecipeDraft): DraftCheck {
  const title = draft.title.trim();
  if (title === '' || title.length > DRAFT_LIMITS.title) return { ok: false };

  const lines = draft.ingredients.map((line) => line.trim()).filter((line) => line !== '');
  const ingredientsText = lines.join('\n');
  if (
    lines.length > DRAFT_LIMITS.ingredientLines ||
    ingredientsText.length > DRAFT_LIMITS.ingredientsText
  ) {
    return { ok: false };
  }

  // The same round trip as the editor: one step per line, then split.
  const stepsText = draft.steps
    .map(foldLineBreaks)
    .filter((step) => step !== '')
    .join('\n');
  if (stepsText.length > DRAFT_LIMITS.stepsText) return { ok: false };
  const steps = splitSteps(stepsText);
  // The database's limits on the saved steps: a count, and the characters
  // with no separator (never more than the text above).
  if (steps.length > DRAFT_LIMITS.steps) return { ok: false };
  if (steps.reduce((sum, step) => sum + step.length, 0) > DRAFT_LIMITS.stepsText) {
    return { ok: false };
  }

  return {
    ok: true,
    ingredientsText,
    recipe: {
      title,
      source_name: optionalText(draft.sourceName, DRAFT_LIMITS.sourceName),
      source_url: httpAddress(draft.sourceUrl),
      servings: wholeNumber(draft.servings, 1, DRAFT_LIMITS.servings),
      active_minutes: wholeNumber(draft.activeMinutes, 0, DRAFT_LIMITS.minutes),
      steps,
    },
  };
}

/** Parse the ingredient text and match each item to the catalog, as the editor does. */
export function ingredientRows(text: string, index: CatalogIndex): RecipeIngredientRow[] {
  const parsed = parseIngredientBlock(text);
  const matches = parsed.map((line) =>
    line.item === null ? { id: null, method: 'none' as const } : matchLineItem(line.item, index),
  );
  return toRecipeIngredientRows(parsed, matches);
}

const MAX_VARIANTS = 8;

/**
 * Addresses that count as "the same page" when looking for a recipe saved
 * before: each address without a fragment, with and without a trailing
 * slash. Only http and https addresses within the length limit are kept.
 */
export function sourceUrlVariants(addresses: readonly (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const address of addresses) {
    if (typeof address !== 'string') continue;
    let url: URL;
    try {
      url = new URL(address.trim());
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    url.hash = '';
    const bare = url.href;
    const toggled = new URL(bare);
    toggled.pathname = toggled.pathname.endsWith('/')
      ? toggled.pathname.replace(/\/+$/, '') || '/'
      : `${toggled.pathname}/`;
    for (const candidate of [bare, toggled.href]) {
      if (candidate.length <= DRAFT_LIMITS.sourceUrl) found.add(candidate);
    }
  }
  return [...found].slice(0, MAX_VARIANTS);
}
