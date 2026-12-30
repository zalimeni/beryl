// Import one batch of Paprika recipes. Pure apart from the injected
// dependencies, so it is tested without a database.
//
// A recipe that matches a saved one is replaced when it was not edited. An
// edited one is kept and reported as "asked", unless the item says the person
// chose to replace it (see docs/recipes.md, "Import from Paprika").
//
// The server never trusts the browser. The batch was checked by
// `parsePaprikaBatch`. Here every recipe is mapped again with the core
// mapper (which strips markup and hidden characters, and applies the
// limits), and then checked with the same rules as the editor form.

import {
  joinTags,
  paprikaToRecipeDraft,
  type CatalogIndex,
  type PaprikaDraft,
  type PaprikaFields,
} from '@beryl/core';
import type { AttentionInput } from '../attention/validate';
import { buildIngredientRows, countFlagged, type RecipeIngredientRow } from '../recipes/build-rows';
import { DEFAULT_ROLE } from '../recipes/options';
import { parseRecipeForm, type RecipeFormValues, type RecipeInput } from '../recipes/validate';
import {
  needsAsk,
  mergeForReplace,
  wantsPicture,
  type ExistingRecipe,
} from '../recipes/import/replace';
import type { SourceInput } from '../recipe-sources/kinds';
import { paprikaSourceText } from '../recipe-sources/paprika-text';
import { KnownRecipes } from './dedupe';
import { readFailureReason } from './messages';
import type { PaprikaBatch, ServerItem } from './schema';
import type { BatchOutcome } from './summary';

type SaveResult = { ok: true; value: string; unchanged?: boolean } | { ok: false; message: string };

/** Needs-attention items recorded for one batch, at most. The rest are still counted. */
export const MAX_ATTENTION_PER_BATCH = 10;

export interface ImportDeps {
  /** The saved recipes that may match these drafts. One or two queries for the whole batch. */
  findSaved(drafts: readonly PaprikaDraft[]): Promise<KnownRecipes>;
  /** The ingredient matching index. Loaded once for the batch. */
  loadIndex(): Promise<CatalogIndex>;
  /** Save a new recipe with `save_recipe`, as not yet reviewed. */
  save(input: RecipeInput, rows: readonly RecipeIngredientRow[]): Promise<SaveResult>;
  /** Replace a saved recipe with `save_recipe`, keeping its id. See `replaceRecipe`. */
  replace(
    id: string,
    input: RecipeInput,
    rows: readonly RecipeIngredientRow[],
  ): Promise<SaveResult>;
  /** Record a needs-attention item. Best effort. */
  recordFailure(item: AttentionInput): Promise<void>;
  /**
   * Keep the recipe's export fields as its source data, after it is saved or
   * replaced. Best effort: it never throws, and a failure changes nothing.
   */
  saveSource?(recipeId: string, source: SourceInput): Promise<void>;
}

/** The editor's field values for a draft. The editor's own checks then run on them. */
export function draftToFormValues(
  draft: PaprikaDraft,
  options: { status: 'keep' | 'to_try'; excludeFromFixtures: boolean },
): RecipeFormValues {
  return {
    title: draft.title,
    sourceName: draft.sourceName ?? '',
    sourceUrl: draft.sourceUrl ?? '',
    servings: draft.servings?.toString() ?? '',
    activeMinutes: draft.activeMinutes?.toString() ?? '',
    unattendedMinutes: '',
    role: DEFAULT_ROLE,
    status: options.status,
    notes: draft.notes ?? '',
    ingredients: draft.ingredients.join('\n'),
    steps: draft.steps.join('\n'),
    tags: joinTags(draft.tags),
    courses: draft.courses.join(','),
    buyAs: '',
    excludeFromFixtures: options.excludeFromFixtures ? 'on' : '',
  };
}

/** A needs-attention item for a recipe that did not import. It holds no file contents. */
export function paprikaFailedItem(
  title: string | null,
  position: number,
  reason: string,
): AttentionInput {
  return {
    kind: 'import_failed',
    summary:
      title === null
        ? 'A recipe in the Paprika file did not import.'
        : `The Paprika recipe "${title}" did not import.`,
    detail: { source: 'paprika', entry: position, reason },
  };
}

type Prepared =
  | {
      kind: 'draft';
      position: number;
      draft: PaprikaDraft;
      /** The export fields the draft was made from, for the source data. */
      fields: PaprikaFields;
      hadWarnings: boolean;
      replaceEdited: boolean;
    }
  | { kind: 'failed'; position: number; reason: string };

function prepare(item: ServerItem): Prepared {
  if ('readError' in item) {
    return { kind: 'failed', position: item.position, reason: readFailureReason(item.readError) };
  }
  const { draft, warnings } = paprikaToRecipeDraft(item.fields);
  if (draft === null) return { kind: 'failed', position: item.position, reason: 'no-title' };
  return {
    kind: 'draft',
    position: item.position,
    draft,
    fields: item.fields,
    hadWarnings: warnings.length > 0,
    replaceEdited: item.replaceEdited === true,
  };
}

/** Keep the export fields of a saved recipe as its source data. Never throws. */
async function keepSource(
  deps: ImportDeps,
  recipeId: string,
  fields: PaprikaFields,
): Promise<void> {
  if (deps.saveSource === undefined) return;
  try {
    await deps.saveSource(recipeId, {
      kind: 'paprika',
      url: null,
      content: paprikaSourceText(fields),
    });
  } catch {
    console.error('keep paprika source failed');
  }
}

/** Import a checked batch. One recipe failing never stops the others. */
export async function importPaprikaBatch(
  batch: PaprikaBatch,
  deps: ImportDeps,
): Promise<BatchOutcome> {
  const prepared = batch.items.map(prepare);
  const drafts = prepared.flatMap((entry) => (entry.kind === 'draft' ? [entry.draft] : []));
  const result: BatchOutcome = {
    imported: 0,
    replaced: 0,
    unchanged: 0,
    kept: 0,
    skipped: 0,
    failed: 0,
    needCheck: 0,
    withWarnings: 0,
    asked: [],
    photos: [],
  };
  let recorded = 0;

  const fail = async (title: string | null, position: number, reason: string): Promise<void> => {
    result.failed += 1;
    if (recorded >= MAX_ATTENTION_PER_BATCH) return;
    recorded += 1;
    try {
      await deps.recordFailure(paprikaFailedItem(title, position, reason));
    } catch {
      console.error('record paprika failure failed');
    }
  };

  const known = drafts.length > 0 ? await deps.findSaved(drafts) : new KnownRecipes();
  const index = drafts.length > 0 ? await deps.loadIndex() : null;

  for (const entry of prepared) {
    if (entry.kind === 'failed') {
      await fail(null, entry.position, entry.reason);
      continue;
    }
    const { draft } = entry;
    const match = known.find(draft.title, draft.sourceName, draft.sourceUrl);
    if (match.kind === 'seen' || match.kind === 'ambiguous') {
      result.skipped += 1;
      continue;
    }
    let existing: ExistingRecipe | null = match.kind === 'saved' ? match.recipe : null;

    // An edited recipe is left alone unless the person chose to replace it.
    if (existing !== null && needsAsk(existing) && !entry.replaceEdited) {
      result.kept += 1;
      result.asked.push({ position: entry.position, recipeId: existing.id, title: existing.title });
      known.add(draft.title, draft.sourceName, draft.sourceUrl);
      continue;
    }

    const parsed = parseRecipeForm(draftToFormValues(draft, batch));
    if (!parsed.ok || index === null) {
      const fields = parsed.ok ? [] : Object.keys(parsed.errors);
      await fail(draft.title, entry.position, `invalid-${fields.join('-') || 'recipe'}`);
      continue;
    }

    const rows = buildIngredientRows(parsed.data.ingredients, index);
    // Look once more just before a new recipe is saved: a batch that overlaps
    // this one may have saved it since the lookup for the whole batch.
    if (existing === null) {
      let again: ReturnType<KnownRecipes['find']>;
      try {
        again = (await deps.findSaved([draft])).find(
          draft.title,
          draft.sourceName,
          draft.sourceUrl,
        );
      } catch {
        await fail(draft.title, entry.position, 'save-failed');
        continue;
      }
      if (again.kind === 'ambiguous') {
        result.skipped += 1;
        continue;
      }
      if (again.kind === 'saved') {
        existing = again.recipe;
        if (needsAsk(existing) && !entry.replaceEdited) {
          result.kept += 1;
          result.asked.push({
            position: entry.position,
            recipeId: existing.id,
            title: existing.title,
          });
          known.add(draft.title, draft.sourceName, draft.sourceUrl);
          continue;
        }
      }
    }
    let saved: SaveResult;
    try {
      saved =
        existing === null
          ? await deps.save(parsed.data, rows)
          : await deps.replace(existing.id, mergeForReplace(existing, parsed.data), rows);
    } catch {
      saved = { ok: false, message: 'save threw' };
    }
    if (!saved.ok) {
      await fail(draft.title, entry.position, existing === null ? 'save-failed' : 'replace-failed');
      continue;
    }

    known.add(draft.title, draft.sourceName, draft.sourceUrl);
    await keepSource(deps, saved.value, entry.fields);
    if (existing === null) result.imported += 1;
    else if (saved.unchanged) result.unchanged += 1;
    else result.replaced += 1;
    // A picture is wanted for a new recipe, and for a replaced one that has none.
    if (existing === null || wantsPicture(existing)) {
      result.photos.push({ position: entry.position, recipeId: saved.value });
    }
    if (entry.hadWarnings) result.withWarnings += 1;
    if (countFlagged(rows) > 0) result.needCheck += 1;
  }
  return result;
}
