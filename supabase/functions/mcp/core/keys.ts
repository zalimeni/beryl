// GENERATED from packages/core/src/connector/keys.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// A cached view of Supabase Auth's public signing keys (JWKS). The fetch
// and the clock are passed in, so this file does no I/O of its own.
//
// Supabase caches the JWKS endpoint for 10 minutes and asks clients not to
// cache it for longer (docs/connector.md links the page). So the set is
// kept for KEY_CACHE_MS. A token with a key id the set lacks makes one
// early refetch, at most once per KEY_REFETCH_MS, so a rotated key is
// picked up without letting bad tokens hammer the endpoint.

import type { Jwk, KeyLookup } from './jwt.ts';

export const KEY_CACHE_MS = 10 * 60 * 1000;
export const KEY_REFETCH_MS = 30 * 1000;

/** The key set could not be fetched or read. A server fault, not a bad token. */
export class KeySourceError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'KeySourceError';
  }
}

export interface KeySourceOptions {
  /** Fetch and parse the JWKS document. Throw on any failure. */
  readonly fetchJwks: () => Promise<unknown>;
  /** The time now, in milliseconds. */
  readonly nowMs: () => number;
}

/** Read `{ keys: [...] }` into a map by key id. Keys without a `kid` are skipped. */
export function parseJwks(document: unknown): Map<string, Jwk> {
  const keys =
    typeof document === 'object' && document !== null
      ? (document as { keys?: unknown }).keys
      : undefined;
  if (!Array.isArray(keys)) throw new KeySourceError('JWKS has no keys array');
  const byId = new Map<string, Jwk>();
  for (const key of keys) {
    if (typeof key !== 'object' || key === null) continue;
    const kid = (key as { kid?: unknown }).kid;
    if (typeof kid === 'string' && kid !== '') byId.set(kid, key as Jwk);
  }
  return byId;
}

/** A KeyLookup backed by a cached JWKS. */
export function createKeyLookup(options: KeySourceOptions): KeyLookup {
  let keys: Map<string, Jwk> | null = null;
  let fetchedAt = -Infinity;
  let inFlight: Promise<void> | null = null;

  async function refresh(): Promise<void> {
    inFlight ??= (async () => {
      try {
        let document: unknown;
        try {
          document = await options.fetchJwks();
        } catch (error) {
          throw new KeySourceError('JWKS fetch failed', { cause: error });
        }
        keys = parseJwks(document);
        fetchedAt = options.nowMs();
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  return async (kid) => {
    const age = options.nowMs() - fetchedAt;
    if (keys === null || age >= KEY_CACHE_MS) await refresh();
    else if (!keys.has(kid) && age >= KEY_REFETCH_MS) await refresh();
    return keys?.get(kid) ?? null;
  };
}
