// GENERATED from packages/core/src/add-recipes/summary.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The one-line results the share Shortcut shows in a notification, and the
// To fix summaries. Pure. Notification text starts with "Beryl:" and stays
// plain (docs/voice.md). A recipe title is untrusted page text: it is
// cleaned and cut before it goes into a sentence.

const TITLE_IN_SUMMARY = 80;

// Control characters, zero-width and invisible marks (U+200B-200F, U+2060-2064,
// U+FEFF), the Arabic letter mark (U+061C), and direction overrides.
/* eslint-disable no-control-regex */
const HIDDEN =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
/* eslint-enable no-control-regex */

/** A title for a notification: no control characters, one line, at most 80 characters. */
export function summaryTitle(title: string): string {
  const clean = title.replace(HIDDEN, ' ');
  const text = clean.replace(/\s+/g, ' ').trim();
  if (text.length <= TITLE_IN_SUMMARY) return text;
  return `${text.slice(0, TITLE_IN_SUMMARY - 1).trimEnd()}…`;
}

export function savedSummary(title: string): string {
  return `Beryl: saved "${summaryTitle(title)}" to try.`;
}

export function alreadySavedSummary(title: string): string {
  return `Beryl: "${summaryTitle(title)}" is already saved.`;
}

export function replacedSummary(title: string): string {
  return `Beryl: updated "${summaryTitle(title)}" from the page.`;
}

export function askedSummary(title: string): string {
  return `Beryl: "${summaryTitle(title)}" is already saved, and you have changed it. Replace or keep it in To fix.`;
}

export const TO_FIX_SUMMARY = 'Beryl: no recipe found. The link is in To fix.';

/** Reason codes kept on a To fix item. Codes only, never page or clipboard text. */
export type RecipesFailReason =
  | 'blocked'
  | 'timeout'
  | 'too-large'
  | 'not-html'
  | 'too-many-redirects'
  | 'unreachable'
  | 'invalid-url'
  | `http-${number}`
  | 'login-wall'
  | 'no-caption'
  | 'no-recipe'
  | 'paywalled'
  | 'recipe-not-parsed'
  | 'recipe-by-message'
  | 'invalid-recipe';

/** The To fix summary for a shared link that gave no recipe. */
export function failureItemSummary(reason: RecipesFailReason, instagram: boolean): string {
  if (reason === 'recipe-not-parsed') {
    return 'A shared post mentions a recipe, but we could not read one.';
  }
  if (reason === 'recipe-by-message') return 'The post offers the recipe by message only.';
  if (reason === 'paywalled') return 'A shared link has its recipe behind a paywall.';
  return instagram
    ? 'A shared Instagram post had no recipe we could read.'
    : 'A shared link had no recipe we could read.';
}
