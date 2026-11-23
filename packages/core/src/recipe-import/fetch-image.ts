// Fetch one recipe picture for the import, through the guarded fetch.
//
// It is the same guard as the page fetch (fetch-page.ts): https only, no IP
// literals or private names, every resolved address checked, redirects
// followed by hand with the same checks on each hop, no cookies, one time
// limit. On top of that the body is limited to 5 MB, and the bytes must be a
// JPEG, PNG, or WebP by their first bytes. The declared content type is only
// used to refuse an obvious page early. Nothing here throws.

import { fetchGuarded, type FetchDeps, type FetchFailure } from './fetch-page';
import { MAX_IMAGE_BYTES, sniffImageType, type ImageType } from './sniff-image';

export type ImageFailure = FetchFailure | { readonly kind: 'not-image' };

export type ImageFetchResult =
  | {
      readonly ok: true;
      readonly bytes: Uint8Array;
      /** The type found by reading the bytes. */
      readonly type: ImageType;
      readonly finalUrl: string;
    }
  | { readonly ok: false; readonly failure: ImageFailure };

// A server may label a picture oddly, so only types that cannot be a picture
// are refused before reading. The bytes decide.
const OPAQUE_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

function maybeImage(mediaType: string): boolean {
  return mediaType.startsWith('image/') || OPAQUE_TYPES.has(mediaType);
}

/**
 * Fetch a picture. The size limit is `MAX_IMAGE_BYTES`. A smaller
 * `deps.maxBytes` is honoured, a larger one is not.
 */
export async function fetchRecipeImage(rawUrl: string, deps: FetchDeps): Promise<ImageFetchResult> {
  const result = await fetchGuarded(rawUrl, deps, {
    accept: 'image/webp,image/jpeg,image/png;q=0.9',
    acceptsType: maybeImage,
    maxBytes: Math.min(deps.maxBytes ?? MAX_IMAGE_BYTES, MAX_IMAGE_BYTES),
  });
  if (!result.ok) {
    return {
      ok: false,
      failure: result.failure.kind === 'wrong-type' ? { kind: 'not-image' } : result.failure,
    };
  }
  const type = sniffImageType(result.bytes);
  if (type === null) return { ok: false, failure: { kind: 'not-image' } };
  return { ok: true, bytes: result.bytes, type, finalUrl: result.finalUrl };
}
