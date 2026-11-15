// Turn an extracted recipe into the editor's starting values. Pure.
//
// Everything stays plain text. The editor shows it in form fields, and React
// escapes it wherever it is displayed. Nothing here builds markup.

import type { ExtractedRecipe } from '@beryl/core';
import { DEFAULT_ROLE } from '../options';
import { joinSteps } from '../steps';
import { emptyValues, LIMITS, type RecipeFormValues } from '../validate';

/** Imported recipes start as "to try", never as "keep". */
export const IMPORT_STATUS = 'to_try' as const;

/**
 * The editor values for an imported recipe. Unattended minutes stay empty on
 * purpose: see the time rule in docs/recipes.md. The role keeps its default.
 */
export function prefillValues(recipe: ExtractedRecipe): RecipeFormValues {
  return {
    ...emptyValues,
    title: recipe.title,
    sourceName: recipe.sourceName ?? '',
    sourceUrl: recipe.sourceUrl ?? '',
    servings: recipe.servings?.toString() ?? '',
    activeMinutes: recipe.activeMinutes?.toString() ?? '',
    unattendedMinutes: '',
    role: DEFAULT_ROLE,
    status: IMPORT_STATUS,
    rating: '',
    notes: '',
    ingredients: recipe.ingredients.join('\n'),
    steps: joinSteps(recipe.steps),
  };
}

const MAX_VARIANTS = 8;

/**
 * Addresses that count as "the same page" when looking for a recipe that was
 * saved before: each address as given, without a fragment, and with and
 * without a trailing slash. Only http and https addresses within the length
 * limit are kept. The list is short and has no repeats.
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
    const withHash = url.href;
    url.hash = '';
    const bare = url.href;
    const toggled = new URL(bare);
    toggled.pathname = toggled.pathname.endsWith('/')
      ? toggled.pathname.replace(/\/+$/, '') || '/'
      : `${toggled.pathname}/`;
    for (const candidate of [withHash, bare, toggled.href]) {
      if (candidate.length <= LIMITS.sourceUrl) found.add(candidate);
    }
  }
  return [...found].slice(0, MAX_VARIANTS);
}
