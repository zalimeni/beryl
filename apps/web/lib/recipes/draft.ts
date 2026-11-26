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
  'notes',
  'ingredients',
  'steps',
  'tags',
  'courses',
  'buyAs',
  'excludeFromFixtures',
] as const satisfies readonly FieldName[];

/** How long to wait after the last keystroke before writing the draft. */
export const DRAFT_DEBOUNCE_MS = 500;

const KEY_PREFIX = 'beryl:recipe-draft:';
const DRAFT_VERSION = 2;
/** The first format, which did not record whether anyone had typed. */
const FIRST_DRAFT_VERSION = 1;

/** The part of `Storage` the draft uses, so tests can pass a fake. */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The storage key for a recipe's draft. A new recipe, typed or imported, is "new". */
export function draftKey(recipeId: string | null): string {
  return `${KEY_PREFIX}${recipeId ?? 'new'}`;
}

/** A stored draft: the fields, and whether a person has typed in them. */
export interface StoredDraft {
  readonly values: RecipeFormValues;
  /** False for a draft seeded from an import that nobody has changed. */
  readonly edited: boolean;
}

/** Write a draft. `edited` is true unless the values came straight from an import. */
export function serializeDraft(values: RecipeFormValues, edited = true): string {
  const picked: Record<string, string> = {};
  for (const name of DRAFT_FIELDS) picked[name] = values[name];
  return JSON.stringify({ version: DRAFT_VERSION, edited, values: picked });
}

/**
 * Read a stored draft. Returns null when there is none, when it is not JSON,
 * or when it does not have every field as text. A draft in the first format
 * has no `edited` flag and counts as edited, the safe choice: it may hold
 * someone's typing, so it is never replaced without asking.
 *
 * A draft kept before buy-as overrides existed has no `buyAs`. With `loaded`
 * (the values the form opened with) it takes the loaded recipe's overrides,
 * so restoring it does not clear them. Without `loaded` it means none.
 */
export function parseStoredDraft(
  raw: string | null,
  loaded?: Pick<RecipeFormValues, 'buyAs'>,
): StoredDraft | null {
  if (raw === null || raw === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // A corrupt draft is treated as no draft. The next write replaces it.
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.values)) return null;
  let edited: boolean;
  if (parsed.version === FIRST_DRAFT_VERSION) edited = true;
  else if (parsed.version === DRAFT_VERSION && typeof parsed.edited === 'boolean') {
    edited = parsed.edited;
  } else return null;
  const stored = parsed.values;
  const values = {} as RecipeFormValues;
  for (const name of DRAFT_FIELDS) {
    // A draft kept before courses existed has no such field: it means none.
    // One kept before buy-as overrides has no `buyAs`: the loaded recipe's
    // overrides stay, so the editor does not send null for every line.
    let value = stored[name];
    if (value === undefined && name === 'courses') value = '';
    if (value === undefined && name === 'buyAs') value = loaded?.buyAs ?? '';
    if (typeof value !== 'string') return null;
    values[name] = value;
  }
  return { values, edited };
}

/** The values of a stored draft, or null. */
export function parseDraft(raw: string | null): RecipeFormValues | null {
  return parseStoredDraft(raw)?.values ?? null;
}

/** True when any field differs. */
export function draftDiffers(draft: RecipeFormValues, initial: RecipeFormValues): boolean {
  return DRAFT_FIELDS.some((name) => draft[name] !== initial[name]);
}

export type ReadResult =
  { readonly ok: true; readonly stored: StoredDraft | null } | { readonly ok: false };

/** Read the draft kept for a form. `ok: false` means storage failed. */
export function readStoredDraft(
  storage: DraftStorage,
  recipeId: string | null,
  loaded?: Pick<RecipeFormValues, 'buyAs'>,
): ReadResult {
  try {
    return { ok: true, stored: parseStoredDraft(storage.getItem(draftKey(recipeId)), loaded) };
  } catch {
    return { ok: false };
  }
}

/**
 * Keep the form's current values. When they match what the form started
 * with, there is nothing to keep, so any old draft is removed. Returns false
 * when storage failed, for example because it is full or blocked. Pass
 * `edited: false` only for values that came straight from an import.
 */
export function writeDraft(
  storage: DraftStorage,
  recipeId: string | null,
  values: RecipeFormValues,
  initial: RecipeFormValues,
  edited = true,
): boolean {
  if (!draftDiffers(values, initial)) return clearDraft(storage, recipeId);
  try {
    storage.setItem(draftKey(recipeId), serializeDraft(values, edited));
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

/** What a form that has just opened should do about the draft on the device. */
export type OpenDecision =
  /** Nothing to do: no draft worth offering, or an edited draft the import matches. */
  | { readonly action: 'none' }
  /** An import with no draft, or an unedited one: write the import, no prompt. */
  | { readonly action: 'replace' }
  /** Not an import, and a draft differs: offer Restore or Discard. */
  | { readonly action: 'offer'; readonly draft: RecipeFormValues }
  /** An import, and an edited draft that differs: ask before replacing it. */
  | { readonly action: 'ask'; readonly draft: RecipeFormValues }
  /** Storage failed. */
  | { readonly action: 'unavailable' };

/**
 * Decide what to do when the form opens. A newer import wins over an older
 * draft, because it often follows a fix to the importer. The exception is a
 * draft that holds a person's own changes: that is asked about first, and
 * not replaced until the person chooses.
 */
export function decideOnOpen(
  recipeId: string | null,
  initial: RecipeFormValues,
  empty: RecipeFormValues,
  read: ReadResult,
): OpenDecision {
  if (!read.ok) return { action: 'unavailable' };
  const { stored } = read;
  if (!shouldSeedDraft(recipeId, initial, empty)) {
    return stored !== null && draftDiffers(stored.values, initial)
      ? { action: 'offer', draft: stored.values }
      : { action: 'none' };
  }
  if (stored === null || !stored.edited) return { action: 'replace' };
  return draftDiffers(stored.values, initial)
    ? { action: 'ask', draft: stored.values }
    : { action: 'none' };
}

/**
 * Whether the form must not write its draft yet. While a question about the
 * earlier draft is open (Restore or Discard, or the import question), the
 * draft on the device is the thing being offered, so typing must not
 * overwrite it.
 */
export function holdsDraftWrites(decision: OpenDecision): boolean {
  return decision.action === 'offer' || decision.action === 'ask';
}

/**
 * Keep the values an import opened the form with, right away, marked as
 * unedited, so a closed tab straight after the import does not lose them
 * and a later import can replace them. Returns false when storage failed.
 */
export function seedDraft(
  storage: DraftStorage,
  recipeId: string | null,
  initial: RecipeFormValues,
  empty: RecipeFormValues,
): boolean {
  if (!shouldSeedDraft(recipeId, initial, empty)) return true;
  return writeDraft(storage, recipeId, initial, empty, false);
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

/**
 * The parameter a successful delete adds to the recipe list's address, with
 * the deleted recipe's id, so the list can clear that recipe's draft. The
 * draft stays until then, so a failed delete does not lose it.
 */
export const DELETED_PARAM = 'deleted';

/** The id to clear from `deleted`, or undefined when it is missing or not an id. */
export function deletedDraftId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[0-9a-f-]{8,64}$/i.test(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
