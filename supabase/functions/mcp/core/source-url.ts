// GENERATED from packages/core/src/recipes/source-url.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The rule for "the same page" when looking for a saved recipe by its source
// address. The web app's imports and the connector use this one copy. Pure.

import { RECIPE_LIMITS } from './recipe-limits.ts';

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
      if (candidate.length <= RECIPE_LIMITS.sourceUrl) found.add(candidate);
    }
  }
  return [...found].slice(0, MAX_VARIANTS);
}
