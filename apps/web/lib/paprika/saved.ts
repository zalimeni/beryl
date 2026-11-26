import 'server-only';
import type { PaprikaDraft } from '@beryl/core';
import { createRecipesClient } from '../recipes/db';
import { EXISTING_COLUMNS, toExisting, type ExistingRow } from '../recipes/import/existing';
import { addressKeys, chunkByLength, ilikeListValue, KnownRecipes } from './dedupe';

// A lookup address must stay short. Each query holds at most this many
// characters of values. A normal batch needs one query of each kind.
const QUERY_CHARS = 3000;
const COLUMNS = EXISTING_COLUMNS;

/**
 * The saved recipes that may match a batch of drafts: those with one of the
 * same source addresses, and those with a title that matches without regard
 * to case. It runs as the signed-in member, so row-level security applies.
 * The exact comparison is made in code, by `KnownRecipes`. Each row also
 * says whether it was edited, for the replace rules.
 */
export async function findSavedRecipes(drafts: readonly PaprikaDraft[]): Promise<KnownRecipes> {
  const supabase = await createRecipesClient();
  const rows: ExistingRow[] = [];

  const addresses = [...new Set(drafts.flatMap((draft) => addressKeys(draft.sourceUrl)))];
  for (const group of chunkByLength(addresses, QUERY_CHARS)) {
    const { data, error } = await supabase.from('recipes').select(COLUMNS).in('source_url', group);
    if (error) throw new Error('find saved recipes by address', { cause: error });
    rows.push(...data);
  }

  const titles = [...new Set(drafts.map((draft) => draft.title))];
  for (const group of chunkByLength(titles, QUERY_CHARS)) {
    const { data, error } = await supabase
      .from('recipes')
      .select(COLUMNS)
      .ilikeAnyOf('title', group.map(ilikeListValue));
    if (!error) {
      rows.push(...data);
      continue;
    }
    // The case-insensitive lookup failed. Fall back to exact titles, which
    // still catches a file that is imported twice. Log the code only.
    console.error('find saved recipes by title failed', { code: error.code });
    const exact = await supabase.from('recipes').select(COLUMNS).in('title', group);
    if (exact.error) throw new Error('find saved recipes by title', { cause: exact.error });
    rows.push(...exact.data);
  }
  const unique = [...new Map(rows.map((row) => [row.id, row])).values()];
  const existing = await toExisting(unique);
  return new KnownRecipes(
    existing.map((recipe) => ({
      title: recipe.title,
      source_name: recipe.sourceName,
      source_url: recipe.sourceUrl,
      existing: recipe,
    })),
  );
}
