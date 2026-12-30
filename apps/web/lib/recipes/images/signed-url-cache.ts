// Keeps a signed picture address for part of its life, so a page read again
// gets the same address and the browser does not download the picture again
// (#345, #533). Pure but for the memory it holds. The memory belongs to one
// server instance, so this is best effort: another instance signs its own.
//
// A path alone is the key. Every member who can read a recipe row may read
// every picture (the storage policy checks the role only), and a caller asks
// only for paths from rows that row-level security let it read.

/** How long a signed address works, in seconds. */
export const SIGNED_URL_SECONDS = 3600;

/**
 * How long one address is handed out. After this it is signed again, so an
 * address on a page always has at least half an hour left.
 */
export const SIGNED_URL_REUSE_SECONDS = 1800;

/** The most addresses kept. Past this, the oldest go. */
export const SIGNED_URL_CACHE_MAX = 2000;

interface Kept {
  url: string;
  signedAt: number;
}

const kept = new Map<string, Kept>();

/** The address kept for a path, or null when there is none young enough. */
export function keptUrl(path: string, now: number): string | null {
  const entry = kept.get(path);
  if (entry === undefined) return null;
  const age = now - entry.signedAt;
  if (age < 0 || age >= SIGNED_URL_REUSE_SECONDS * 1000) {
    kept.delete(path);
    return null;
  }
  return entry.url;
}

/** Keep a new address. `signedAt` is the time the signing was asked for. */
export function keepUrl(path: string, url: string, signedAt: number): void {
  kept.delete(path);
  kept.set(path, { url, signedAt });
  for (const oldest of kept.keys()) {
    if (kept.size <= SIGNED_URL_CACHE_MAX) break;
    kept.delete(oldest);
  }
}

/** Forget everything. For tests. */
export function forgetSignedUrls(): void {
  kept.clear();
}
