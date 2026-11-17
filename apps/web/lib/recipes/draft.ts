// A draft of the recipe form, kept on this device only (localStorage), so a
// phone that sleeps or a reloaded tab does not lose what was typed. Drafts are
// never sent to the server.
//
// Pure apart from the storage passed in, so it is unit tested. Storage can
// be missing, full, or blocked: every read and write here catches that and
// reports it, and the caller decides what to show.

import type { FieldName, RecipeFormValues } from './validate';

/**
 * The form's field names. Kept here rather than imported from `validate.ts`
 * so the client form does not bundle the validation schema. A test checks
 * that the two lists match.
 */
export const DRAFT_FIELDS = [
  'title',
  'sourceName',
  'sourceUrl',
  'servings',
  'activeMinutes',
  'unattendedMinutes',
  'role',
  'status',
  'rating',
  'notes',
  'ingredients',
  'steps',
  'tags',
  'excludeFromFixtures',
] as const satisfies readonly FieldName[];

/** How long to wait after the last keystroke before writing the draft. */
export const DRAFT_DEBOUNCE_MS = 500;

const KEY_PREFIX = 'beryl:recipe-draft:';
const DRAFT_VERSION = 1;

/** The part of `Storage` the draft uses, so tests can pass a fake. */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The storage key for a recipe's draft. A new recipe, typed or imported, is "new". */
export function draftKey(recipeId: string | null): string {
  return `${KEY_PREFIX}${recipeId ?? 'new'}`;
}

export function serializeDraft(values: RecipeFormValues): string {
  const picked: Record<string, string> = {};
  for (const name of DRAFT_FIELDS) picked[name] = values[name];
  return JSON.stringify({ version: DRAFT_VERSION, values: picked });
}

/**
 * Read a stored draft. Returns null when there is none, when it is not JSON,
 * or when it does not have every field as text.
 */
export function parseDraft(raw: string | null): RecipeFormValues | null {
  if (raw === null || raw === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // A corrupt draft is treated as no draft. The next write replaces it.
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== DRAFT_VERSION || !isRecord(parsed.values)) {
    return null;
  }
  const stored = parsed.values;
  const values = {} as RecipeFormValues;
  for (const name of DRAFT_FIELDS) {
    const value = stored[name];
    if (typeof value !== 'string') return null;
    values[name] = value;
  }
  return values;
}

/** True when any field differs. */
export function draftDiffers(draft: RecipeFormValues, initial: RecipeFormValues): boolean {
  return DRAFT_FIELDS.some((name) => draft[name] !== initial[name]);
}

/** The draft to offer: a stored draft that differs from what the form starts with. */
export function draftToOffer(
  raw: string | null,
  initial: RecipeFormValues,
): RecipeFormValues | null {
  const draft = parseDraft(raw);
  return draft !== null && draftDiffers(draft, initial) ? draft : null;
}

export type ReadResult =
  { readonly ok: true; readonly draft: RecipeFormValues | null } | { readonly ok: false };

/** Read the draft to offer for a form. `ok: false` means storage failed. */
export function readDraft(
  storage: DraftStorage,
  recipeId: string | null,
  initial: RecipeFormValues,
): ReadResult {
  try {
    return { ok: true, draft: draftToOffer(storage.getItem(draftKey(recipeId)), initial) };
  } catch {
    return { ok: false };
  }
}

/**
 * Keep the form's current values. When they match what the form started
 * with, there is nothing to keep, so any old draft is removed. Returns false
 * when storage failed, for example because it is full or blocked.
 */
export function writeDraft(
  storage: DraftStorage,
  recipeId: string | null,
  values: RecipeFormValues,
  initial: RecipeFormValues,
): boolean {
  if (!draftDiffers(values, initial)) return clearDraft(storage, recipeId);
  try {
    storage.setItem(draftKey(recipeId), serializeDraft(values));
    return true;
  } catch {
    return false;
  }
}

/**
 * What a form's values are compared with to decide whether there is
 * anything to keep. A new recipe is compared with the empty form, so a form
 * that opens with imported values keeps its draft until the person empties
 * it. An edit is compared with the saved values.
 */
export function draftBaseline(
  recipeId: string | null,
  initial: RecipeFormValues,
  empty: RecipeFormValues,
): RecipeFormValues {
  return recipeId === null ? empty : initial;
}

/**
 * Whether a form that has just opened is already worth a draft: a new
 * recipe that starts with values, which is what an import gives. An edit of
 * a saved recipe never is, and nor is an empty new form.
 */
export function shouldSeedDraft(
  recipeId: string | null,
  initial: RecipeFormValues,
  empty: RecipeFormValues,
): boolean {
  return recipeId === null && draftDiffers(initial, empty);
}

/**
 * Keep the values a form opened with, right away, when they are worth it
 * (see `shouldSeedDraft`). `existing` is what was read from the device when
 * the form opened: an older draft that differs is left alone, so opening an
 * import never silently replaces what someone typed earlier. Returns false
 * only when storage failed.
 */
export function seedDraft(
  storage: DraftStorage,
  recipeId: string | null,
  initial: RecipeFormValues,
  empty: RecipeFormValues,
  existing: RecipeFormValues | null,
): boolean {
  if (existing !== null || !shouldSeedDraft(recipeId, initial, empty)) return true;
  return writeDraft(storage, recipeId, initial, empty);
}

/** Remove a draft. Returns false when storage failed. */
export function clearDraft(storage: DraftStorage, recipeId: string | null): boolean {
  try {
    storage.removeItem(draftKey(recipeId));
    return true;
  } catch {
    return false;
  }
}

/**
 * The flag a successful save adds to the recipe page's address, so that page
 * can clear the draft the form kept. "new" covers typed and imported recipes.
 */
export const SAVED_PARAM = 'saved';
export type SavedFlag = 'new' | 'edit';

export function savedFlag(recipeId: string | null): SavedFlag {
  return recipeId === null ? 'new' : 'edit';
}

/**
 * Which draft to clear on the recipe page, from the flag in its address.
 * Returns undefined when the flag is missing or unknown: nothing to clear.
 * Returns null for the new-recipe draft, or the recipe id for an edit draft.
 */
export function draftIdToClear(flag: unknown, recipeId: string): string | null | undefined {
  if (flag === 'new') return null;
  if (flag === 'edit') return recipeId;
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
