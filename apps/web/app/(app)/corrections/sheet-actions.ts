'use server';

import { parseIngredientLine } from '@beryl/core';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireRole } from '../../../lib/auth/session';
import { findIngredient } from '../../../lib/attention/mutations';
import {
  likelyMatches,
  parseSheet,
  parseSplit,
  type SheetFieldErrors,
} from '../../../lib/corrections/line-sheet';
import {
  loadLineExtras,
  saveSheetLine,
  splitLine,
} from '../../../lib/corrections/line-sheet-server';
import { recipeOfFlaggedLine, shareOfferFor } from '../../../lib/feedback/share-offer';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';
import { createRecipesClient } from '../../../lib/recipes/db';
import { loadCatalog } from '../../../lib/recipes/queries';

// requireRole only decides where to redirect. Row-level security is what
// refuses the wrong role, and the database checks every value again. Every
// argument is checked here, because a server action is a public endpoint.

const BAD_REQUEST = 'That did not look right. Reload the page and try again.';

export type SheetResult =
  | {
      readonly status: 'success';
      readonly message: string;
      /** Set when this fix finished the recipe's last To fix item: offer to share the fixes. */
      readonly shareRecipeId?: string;
    }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly fieldErrors: SheetFieldErrors;
    };

const error = (message: string, fieldErrors: SheetFieldErrors = {}): SheetResult => ({
  status: 'error',
  message,
  fieldErrors,
});

const valuesSchema = z.object({
  amount: z.string().max(40),
  unit: z.string().max(40),
  ingredient: z.string().max(200),
  note: z.string().max(400),
  buyAs: z.string().max(20),
});

const saveSchema = z.object({
  line: z.uuid(),
  values: valuesSchema,
  /** False when the sheet did not show "How you buy it". */
  includeBuyAs: z.boolean(),
});

/** Refresh every page, so the header badge, the lists, and the recipe agree. */
function refresh(): void {
  revalidatePath('/', 'layout');
}

/**
 * Save the Fix line sheet for one stored line: the reading, the flag, the
 * correction record, and the rewritten line text.
 */
export async function saveSheetAction(input: unknown): Promise<SheetResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const request = saveSchema.safeParse(input);
  if (!request.success) return error(BAD_REQUEST);

  const parsed = parseSheet(request.data.values);
  if (!parsed.ok) return error('Fix the highlighted fields and save again.', parsed.errors);

  let canonicalId: string | null = null;
  if (parsed.reading.ingredient !== '') {
    const found = await findIngredient(parsed.reading.ingredient);
    if (!found.ok) return error(found.message);
    if (found.value === null) {
      return error('Fix the highlighted fields and save again.', {
        ingredient: 'Choose an ingredient from the list, or clear this field.',
      });
    }
    canonicalId = found.value.id;
  }

  const flaggedIn = await recipeOfFlaggedLine(request.data.line);
  const saved = await saveSheetLine(request.data.line, parsed, canonicalId, {
    setBuyAs: request.data.includeBuyAs,
  });
  if (!saved.ok) return error(saved.message);
  refresh();
  const message = 'Saved. The line is fixed.';
  const shareRecipeId = await shareOfferFor(flaggedIn);
  return shareRecipeId
    ? { status: 'success', message, shareRecipeId }
    : { status: 'success', message };
}

/** Split one stored line into two lines. Each part is read again. */
export async function splitSheetAction(input: unknown): Promise<SheetResult> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const split = parseSplit(input);
  if (split === null) return error('Write both lines, one item each.');
  const flaggedIn = await recipeOfFlaggedLine(split.line);
  const result = await splitLine(split.line, split.first, split.second);
  if (!result.ok) return error(result.message);
  refresh();
  const message = 'Split into two lines.';
  const shareRecipeId = await shareOfferFor(flaggedIn);
  return shareRecipeId
    ? { status: 'success', message, shareRecipeId }
    : { status: 'success', message };
}

export interface SheetHints {
  /** The line as the recipe first had it, for "From the recipe". */
  original: string;
  /** The line's buy-as kind, or null. Null too in the editor. */
  buyAs: string | null;
  /** Names of likely catalog matches, the current match first. */
  candidates: string[];
}

const hintsSchema = z.object({
  /** The stored line, or null in the editor where the line is not stored yet. */
  line: z.uuid().nullable(),
  text: z.string().min(1).max(400),
  current: z.string().max(200),
});

/** The pills for a line, and its original text when it is stored. */
export async function sheetHintsAction(input: unknown): Promise<SheetHints | null> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const request = hintsSchema.safeParse(input);
  if (!request.success) return null;
  const { line, text, current } = request.data;
  try {
    const [catalog, extras] = await Promise.all([
      loadCatalog(),
      line === null ? Promise.resolve({ original: text, buyAs: null }) : loadLineExtras(line, text),
    ]);
    const { original, buyAs } = extras;
    const wording = parseIngredientLine(original).item;
    return {
      original,
      buyAs,
      candidates: likelyMatches(original, wording, catalog, current === '' ? null : current),
    };
  } catch {
    console.error('load sheet hints failed');
    return null;
  }
}

const searchSchema = z.string().trim().min(2).max(60);

/** Catalog names that contain what was typed, for the "Other…" search. */
export async function searchIngredientsAction(query: unknown): Promise<string[]> {
  await requireRole(RECIPE_EDITOR_ROLES);
  const checked = searchSchema.safeParse(query);
  if (!checked.success) return [];
  // % and _ are wildcards in a pattern, so they are taken out of the text.
  const pattern = checked.data.toLowerCase().replace(/[%_\\]/g, ' ');
  const supabase = await createRecipesClient();
  const { data, error: failed } = await supabase
    .from('canonical_ingredients')
    .select('name')
    .ilike('name', `%${pattern}%`)
    .order('name')
    .limit(8);
  if (failed) {
    console.error('search ingredients failed', { code: failed.code });
    return [];
  }
  return data.map((row) => row.name);
}
