// GENERATED from packages/core/src/recipe-import/instagram-export.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Read the saved collections from an Instagram "Download your information"
// export, in JSON format. Pure. The export is the person's own file, but it
// is still untrusted input: every field is checked and every list is capped.
//
// Layout (documented in docs/recipes.md, "Import from Instagram"):
//   - The file is `saved_collections.json`. In current exports it is at
//     `your_instagram_activity/saved/saved_collections.json`. Older exports
//     have it at `saved/saved_collections.json`. Only the file name is used.
//   - It holds `{ "saved_saved_collections": [row, ...] }`. Each row has a
//     `title` and a `string_map_data` object of labelled entries, each with
//     `value`, `href`, or `timestamp`.
//   - Rows are positional. A header row (no entry with `href`) names a
//     collection, in the entry labelled "Name" (older exports: "name"). The
//     rows after it, up to the next header, are its posts. A post row has an
//     entry with the post's `href`.
//   - The labels are in the export's language, so a header is told from a
//     post by whether it has an `href`, not by its labels.
//   - Newer exports (seen 2026-11) hold a top-level array instead. Each entry is
//     one collection: `{ timestamp, media, label_values }`. `label_values`
//     holds `{ label, value }` entries (the one labelled "Name" is the
//     collection name) and one `{ title, dict }` entry whose `dict` nests the
//     posts. Post links are `href` (or `value`) strings anywhere inside that
//     nesting, so every nested level is walked, to a capped depth.
//   - `saved_posts.json` (`saved_saved_media`) lists every saved post with no
//     collection. It cannot narrow to one collection, so it is refused with
//     its own reason.

/** One saved post link, in a fixed form so it can be compared. */
export interface InstagramPostLink {
  /** `https://www.instagram.com/p/<code>/` or `https://www.instagram.com/reel/<code>/`. */
  url: string;
  kind: 'p' | 'reel';
  code: string;
}

export interface InstagramCollection {
  name: string;
  posts: InstagramPostLink[];
}

export type InstagramExportRead =
  | { kind: 'collections'; collections: InstagramCollection[] }
  /** The file is `saved_posts.json`, which has no collections. */
  | { kind: 'saved-posts-only' }
  /** Not a saved-collections file. */
  | { kind: 'unknown' };

export type CollectionPick =
  | { ok: true; name: string; posts: InstagramPostLink[] }
  /** No collection has that name. `names` are the names found, in file order. */
  | { ok: false; names: string[] };

export const INSTAGRAM_EXPORT_LIMITS = {
  /** Rows read from the collections file. The rest are ignored. */
  rows: 50_000,
  /** Collections kept. */
  collections: 500,
  /** Characters of a collection name. */
  name: 100,
  /** Characters of a post link. */
  href: 500,
} as const;

/** The file inside the export zip that holds saved collections. */
export const SAVED_COLLECTIONS_FILE = 'saved_collections.json';

const HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com']);
const CODE = /^[A-Za-z0-9_-]{5,64}$/;
const USER = /^[A-Za-z0-9._]{1,30}$/;

/** The path words for a post, each with the form it is kept as. */
const POST_KINDS: Readonly<Record<string, InstagramPostLink['kind']>> = {
  p: 'p',
  reel: 'reel',
  reels: 'reel',
  tv: 'p',
};

/**
 * The fixed form of an Instagram post or reel link, or null for any other
 * link. Accepts `/p/<code>/`, `/reel/<code>/`, `/reels/<code>/`, and
 * `/tv/<code>/`, also after a user name (`/<user>/p/<code>/`). The query and
 * fragment are dropped. A `/share/...` link is not one: its code is not the
 * post's, so it has to be followed first.
 */
export function parseInstagramPostUrl(raw: string): InstagramPostLink | null {
  if (raw.length > INSTAGRAM_EXPORT_LIMITS.href) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username !== '' || url.password !== '' || url.port !== '') return null;
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split('/').filter((part) => part !== '');
  if (parts.length === 3 && parts[0] !== 'share' && USER.test(parts[0] ?? '')) parts.shift();
  if (parts.length !== 2) return null;
  const [word = '', code] = parts;
  const kind = Object.hasOwn(POST_KINDS, word) ? POST_KINDS[word] : undefined;
  if (kind === undefined || code === undefined || !CODE.test(code)) return null;
  return { url: `https://www.instagram.com/${kind}/${code}/`, kind, code };
}

/**
 * The post a typed or shared link points to, or null. The query and fragment
 * ("?img_index=3", "?igsh=...") do not name the post, so they are dropped
 * before the length limit: a long one must not turn a post into a web page.
 */
export function instagramPostOf(address: string): InstagramPostLink | null {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return null;
  }
  url.search = '';
  url.hash = '';
  return parseInstagramPostUrl(url.href);
}

/** True for an Instagram `/share/...` link, which redirects to the post. */
export function isInstagramShareLink(address: string): boolean {
  try {
    const url = new URL(address.trim());
    return HOSTS.has(url.hostname.toLowerCase()) && url.pathname.startsWith('/share/');
  } catch {
    return false;
  }
}

/**
 * Where a followed `/share/...` link ended. Instagram may send it to its
 * sign-in page, which names the post in `next`.
 */
export type ShareLanding =
  | { kind: 'post'; post: InstagramPostLink; url: string }
  | { kind: 'login-wall' }
  | { kind: 'other' };

export function shareLanding(finalUrl: string): ShareLanding {
  const post = instagramPostOf(finalUrl);
  if (post !== null) return { kind: 'post', post, url: finalUrl };
  let url: URL;
  let next: URL;
  try {
    url = new URL(finalUrl);
    if (!HOSTS.has(url.hostname.toLowerCase()) || !url.pathname.startsWith('/accounts/login')) {
      return { kind: 'other' };
    }
    next = new URL(url.searchParams.get('next') ?? '', url);
  } catch {
    return { kind: 'other' };
  }
  const named = instagramPostOf(next.href);
  return named === null ? { kind: 'login-wall' } : { kind: 'post', post: named, url: next.href };
}

/**
 * Many posts with several pictures put the recipe in them, and Beryl cannot
 * read pictures. Instagram adds `img_index` to the link of such a post. True
 * when that explains a reading with no recipe. Never for an offer by message,
 * or for a post that was not read.
 */
export function recipeMayBeInImages(reason: string, sharedUrl: string): boolean {
  if (reason !== 'no-recipe' && reason !== 'recipe-not-parsed') return false;
  try {
    return new URL(sharedUrl.trim()).searchParams.has('img_index');
  } catch {
    return false;
  }
}

/** What an open To fix item for a post already says. */
export interface KeptReason {
  reason: string;
  hasCaption: boolean;
  /** False for an item from a web import made before posts were read. */
  hasSource: boolean;
}

const NONE_FOUND = new Set(['no-recipe', 'recipe-not-parsed']);

/**
 * Whether a new reading of a post should replace the reason and summary on its
 * open item. `recipes_record_failure` has the same rules in SQL. Keep the two
 * the same. An offer by message is never replaced, and always replaces.
 * "In the pictures" beats "none found", never the other way round. Otherwise
 * an item with no caption takes the new reason when this reading has a
 * caption, or when the item has no source.
 */
export function isBetterPostReason(
  kept: KeptReason,
  next: { reason: string; hasCaption: boolean },
): boolean {
  if (kept.reason === 'recipe-by-message') return false;
  if (next.reason === 'recipe-by-message') return true;
  if (next.reason === 'recipe-in-images' && NONE_FOUND.has(kept.reason)) return true;
  if (kept.reason === 'recipe-in-images' && NONE_FOUND.has(next.reason)) return false;
  return !kept.hasCaption && (next.hasCaption || !kept.hasSource);
}

/** Both link forms for a post, since Instagram serves a reel at `/p/` too. */
export function instagramPostUrlVariants(link: InstagramPostLink): string[] {
  return [
    `https://www.instagram.com/p/${link.code}/`,
    `https://www.instagram.com/reel/${link.code}/`,
  ];
}

/** True when a zip entry name is the saved-collections file. Folders are ignored. */
export function isSavedCollectionsEntry(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith('__macosx/')) return false;
  return lower.slice(lower.lastIndexOf('/') + 1) === SAVED_COLLECTIONS_FILE;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The labelled entries of a row, as plain objects. */
function entriesOf(row: unknown): Record<string, unknown>[] {
  if (!isObject(row)) return [];
  const map = row['string_map_data'];
  if (!isObject(map)) return [];
  return Object.values(map).filter(isObject);
}

function stringField(entry: Record<string, unknown>, key: string): string | null {
  const value = entry[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** A collection name: control and hidden characters removed, spaces collapsed, capped. */
function cleanName(raw: string): string {
  const kept = raw.replace(/[\p{Cc}\p{Cf}]/gu, '');
  return kept.replace(/\s+/g, ' ').trim().slice(0, INSTAGRAM_EXPORT_LIMITS.name);
}

/** The name of a header row: its "Name" entry, else the first entry with text. */
function headerName(entries: readonly Record<string, unknown>[], row: unknown): string | null {
  const map = isObject(row) && isObject(row['string_map_data']) ? row['string_map_data'] : {};
  for (const label of ['Name', 'name']) {
    const entry = map[label];
    if (isObject(entry)) {
      const value = stringField(entry, 'value');
      if (value !== null) return cleanName(value);
    }
  }
  for (const entry of entries) {
    const value = stringField(entry, 'value');
    if (value !== null) return cleanName(value);
  }
  return null;
}

/** Nesting levels walked inside one new-shape collection. */
const NEW_SHAPE_DEPTH = 12;

/** The name of a new-shape collection: its "Name" entry, else its first text entry. */
function newShapeName(labelValues: readonly unknown[]): string | null {
  const entries = labelValues.filter(isObject);
  const named = entries.find((e) => e['label'] === 'Name' || e['label'] === 'name');
  for (const entry of named === undefined ? entries : [named, ...entries]) {
    const value = stringField(entry, 'value');
    if (value !== null) return cleanName(value);
  }
  return null;
}

/** Every `href` and `value` string under a node, to a capped depth, in order. */
function collectLinks(node: unknown, depth: number, out: string[]): void {
  if (depth > NEW_SHAPE_DEPTH || out.length >= INSTAGRAM_EXPORT_LIMITS.rows) return;
  if (Array.isArray(node)) {
    for (const item of node) collectLinks(item, depth + 1, out);
    return;
  }
  if (!isObject(node)) return;
  for (const key of ['href', 'value']) {
    const text = stringField(node, key);
    if (text !== null && text.length <= INSTAGRAM_EXPORT_LIMITS.href) out.push(text);
  }
  collectLinks(node['dict'], depth + 1, out);
}

/** Read the new shape: a top-level array, one entry per collection. */
function readNewShape(rows: readonly unknown[]): InstagramCollection[] {
  const collections: InstagramCollection[] = [];
  for (const row of rows.slice(0, INSTAGRAM_EXPORT_LIMITS.rows)) {
    if (!isObject(row) || !Array.isArray(row['label_values'])) continue;
    const labelValues: unknown[] = row['label_values'];
    const name = newShapeName(labelValues);
    if (name === null || name === '') continue;
    if (collections.length >= INSTAGRAM_EXPORT_LIMITS.collections) break;
    const hrefs: string[] = [];
    collectLinks(
      labelValues.filter((entry) => isObject(entry) && 'dict' in entry),
      0,
      hrefs,
    );
    const seen = new Set<string>();
    const posts: InstagramPostLink[] = [];
    for (const href of hrefs) {
      const link = parseInstagramPostUrl(href);
      if (link === null || seen.has(link.code)) continue;
      seen.add(link.code);
      posts.push(link);
    }
    collections.push({ name, posts });
  }
  return collections;
}

/** True when a top-level array looks like new-shape collections. */
function looksNewShape(rows: readonly unknown[]): boolean {
  return rows.some((row) => isObject(row) && Array.isArray(row['label_values']));
}

/** Read a parsed saved-collections file. Never throws. */
export function readInstagramExport(json: unknown): InstagramExportRead {
  if (Array.isArray(json)) {
    return looksNewShape(json)
      ? { kind: 'collections', collections: readNewShape(json) }
      : { kind: 'unknown' };
  }
  if (!isObject(json)) return { kind: 'unknown' };
  const rows = json['saved_saved_collections'];
  if (!Array.isArray(rows)) {
    return Array.isArray(json['saved_saved_media'])
      ? { kind: 'saved-posts-only' }
      : { kind: 'unknown' };
  }

  const collections: InstagramCollection[] = [];
  let current: { collection: InstagramCollection; seen: Set<string> } | null = null;
  for (const row of rows.slice(0, INSTAGRAM_EXPORT_LIMITS.rows)) {
    const entries = entriesOf(row);
    const hrefs = entries.flatMap((entry) => stringField(entry, 'href') ?? []);
    if (hrefs.length === 0) {
      const name = headerName(entries, row);
      if (name === null || name === '') continue;
      if (collections.length >= INSTAGRAM_EXPORT_LIMITS.collections) break;
      current = { collection: { name, posts: [] }, seen: new Set() };
      collections.push(current.collection);
      continue;
    }
    if (current === null) continue;
    for (const href of hrefs) {
      const link = parseInstagramPostUrl(href);
      if (link === null || current.seen.has(link.code)) continue;
      current.seen.add(link.code);
      current.collection.posts.push(link);
    }
  }
  return { kind: 'collections', collections };
}

/** Fold a name for comparison: case, accents' composed form, and spaces. */
function foldName(name: string): string {
  return cleanName(name).normalize('NFC').toLocaleLowerCase('en');
}

/**
 * The posts in the collection with this name, matched without regard to case.
 * Two collections with the same name are joined. With no match, the names found.
 */
export function pickCollection(
  collections: readonly InstagramCollection[],
  wanted: string,
): CollectionPick {
  const key = foldName(wanted);
  const matches = key === '' ? [] : collections.filter((c) => foldName(c.name) === key);
  if (matches.length === 0) {
    return { ok: false, names: [...new Set(collections.map((c) => c.name))] };
  }
  const seen = new Set<string>();
  const posts: InstagramPostLink[] = [];
  for (const post of matches.flatMap((c) => c.posts)) {
    if (seen.has(post.code)) continue;
    seen.add(post.code);
    posts.push(post);
  }
  return { ok: true, name: matches[0]?.name ?? wanted, posts };
}
