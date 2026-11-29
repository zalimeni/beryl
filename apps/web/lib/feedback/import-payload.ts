import 'server-only';
import { PARSER_VERSION } from '@beryl/core';
import { createRecipesClient } from '../recipes/db';
import {
  fitPayload,
  type ImportPayload,
  type PayloadCorrection,
  type PayloadFailure,
  type PayloadLine,
} from './payload';
import type { ImportKind } from './validate';

export type BuiltPayload =
  | { readonly ok: true; readonly payload: ImportPayload }
  | { readonly ok: false; readonly message: string };

const FAILURES_LIMIT = 20;
const CORRECTIONS_LIMIT = 500;
const LINES_LIMIT = 500;
const NOT_FOUND = 'That recipe was not found. It may have been deleted.';

const fail = (what: string, error: { code?: string }): BuiltPayload => {
  // Log the code only, never row data.
  console.error(`${what} failed`, { code: error.code });
  return { ok: false, message: 'The data for that report could not be read. Try again.' };
};

/**
 * Build the data for an import report from the database, as the signed-in
 * person (row-level security applies). Nothing here comes from the browser
 * except the recipe id, which is looked up. With no recipe, the report holds
 * the most recent failed imports instead. With `failureId` (a report from one
 * failed import item), only that item is included. Everything in it is untrusted text.
 */
export async function buildImportPayload(
  kind: ImportKind,
  recipeId: string | null,
  failureId: string | null = null,
): Promise<BuiltPayload> {
  const supabase = await createRecipesClient();
  const base = {
    version: 1,
    kind,
    parser_version: PARSER_VERSION,
    truncated: false,
  } as const;

  let failuresQuery = supabase
    .from('attention_items')
    .select('recipe_id, summary, detail, created_at, resolved_at')
    .eq('kind', 'import_failed')
    .order('created_at', { ascending: false })
    .limit(FAILURES_LIMIT);
  if (recipeId !== null) failuresQuery = failuresQuery.eq('recipe_id', recipeId);
  if (failureId !== null) failuresQuery = failuresQuery.eq('id', failureId);

  if (recipeId === null) {
    const failures = await failuresQuery;
    if (failures.error) return fail('load failed imports', failures.error);
    return {
      ok: true,
      payload: fitPayload({
        ...base,
        recipe: null,
        source: null,
        lines: [],
        corrections: [],
        failures: failures.data satisfies PayloadFailure[],
      }),
    };
  }

  const [recipe, source, lines, corrections, failures] = await Promise.all([
    supabase
      .from('recipes')
      .select('id, title, exclude_from_fixtures')
      .eq('id', recipeId)
      .maybeSingle(),
    supabase
      .from('recipe_sources')
      .select('source_kind, source_url, captured_at, content')
      .eq('recipe_id', recipeId)
      .maybeSingle(),
    supabase
      .from('recipe_ingredients')
      .select(
        'position, section, original_text, quantity, quantity_max, unit, item, note, needs_review, flag_only_unmatched, fixed_at, canonical_ingredients(name)',
      )
      .eq('recipe_id', recipeId)
      .order('position')
      .limit(LINES_LIMIT),
    supabase
      .from('parse_corrections')
      .select('kind, original_text, parser_version, parsed, corrected, flag_reasons, created_at')
      .eq('recipe_id', recipeId)
      .order('created_at')
      .limit(CORRECTIONS_LIMIT),
    failuresQuery,
  ]);
  if (recipe.error) return fail('load recipe for report', recipe.error);
  if (source.error) return fail('load source for report', source.error);
  if (lines.error) return fail('load lines for report', lines.error);
  if (corrections.error) return fail('load corrections for report', corrections.error);
  if (failures.error) return fail('load failures for report', failures.error);
  if (recipe.data === null) return { ok: false, message: NOT_FOUND };
  if (kind === 'import_fixes' && recipe.data.exclude_from_fixtures) {
    return { ok: false, message: 'This recipe is set to stay out of shared test data.' };
  }

  const payloadLines: PayloadLine[] = lines.data.map(({ canonical_ingredients, ...row }) => ({
    ...row,
    ingredient: canonical_ingredients?.name ?? null,
  }));
  const payloadCorrections: PayloadCorrection[] = corrections.data;
  return {
    ok: true,
    payload: fitPayload({
      ...base,
      recipe: { id: recipe.data.id, title: recipe.data.title },
      source: source.data
        ? {
            kind: source.data.source_kind,
            url: source.data.source_url,
            captured_at: source.data.captured_at,
            content: source.data.content,
          }
        : null,
      lines: payloadLines,
      corrections: payloadCorrections,
      failures: failures.data,
    }),
  };
}
