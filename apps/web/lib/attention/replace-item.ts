// The "Imported again; replace?" To fix item (issue #359). Pure.
//
// Send to Beryl files it when a shared page is already saved and the saved
// recipe has been edited. The item holds the page address in `detail.url`
// and the recipe in `recipe_id`. Replace reads the page again on the server,
// so nothing but the item's id comes from the browser.

export const IMPORT_AGAIN_KIND = 'import_again';

/** The columns of an item that Replace needs. */
export interface ReplaceItemRow {
  kind: string;
  recipe_id: string | null;
  detail: unknown;
  resolved_at: string | null;
  /** The address the recipe is saved with now, or null when it has none. */
  recipe_source_url: string | null;
}

/** What Replace needs to read the page again. */
export interface ReplaceTarget {
  url: string;
  recipeId: string;
}

/** True for an Instagram address. Its posts are not read by the page importer. */
export function isInstagramAddress(address: string): boolean {
  try {
    const host = new URL(address).hostname.toLowerCase();
    return host === 'instagram.com' || host.endsWith('.instagram.com');
  } catch {
    return false;
  }
}

/** The address kept on an item, when it is a web address. */
export function itemUrl(detail: unknown): string | null {
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) return null;
  const { url } = detail as { url?: unknown };
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  return url;
}

/** Whether the item is one Replace may be offered for: open, with a recipe and a web address. */
export function canOfferReplace(
  row: Pick<ReplaceItemRow, 'kind' | 'recipe_id' | 'detail' | 'resolved_at'>,
): boolean {
  if (row.kind !== IMPORT_AGAIN_KIND || row.resolved_at !== null || row.recipe_id === null) {
    return false;
  }
  const url = itemUrl(row.detail);
  return url !== null && !isInstagramAddress(url);
}

/**
 * What Replace reads: an open import_again item whose recipe is still saved
 * with a web address that is not an Instagram post. The page fetched is the
 * address the recipe is saved with now, never the one in `detail`, so what an
 * item says cannot send the server to another page.
 */
export function replaceTarget(row: ReplaceItemRow): ReplaceTarget | null {
  if (row.kind !== IMPORT_AGAIN_KIND || row.resolved_at !== null || row.recipe_id === null) {
    return null;
  }
  const url = row.recipe_source_url;
  if (url === null || !/^https?:\/\//i.test(url) || isInstagramAddress(url)) return null;
  return { url, recipeId: row.recipe_id };
}

export const REPLACE_ITEM_MESSAGES = {
  gone: 'That item was already dealt with, or it cannot be replaced from here.',
  replaced: 'Replaced with the new copy.',
  kept: 'Kept yours.',
} as const;
