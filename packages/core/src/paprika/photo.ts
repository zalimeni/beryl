// Read the photo of a Paprika recipe. Pure.
//
// A Paprika recipe holds its photo as base64 text in `photo_data`. This
// reads it with the same rules as a picture fetched from a page: at most 5 MB
// once decoded, and a JPEG, PNG, or WebP by its first bytes. Anything else
// gives null. `pickPaprikaFields` still drops the photo fields, so reading a
// photo is a separate, deliberate step on one recipe at a time.

import { MAX_IMAGE_BYTES, sniffImageType, type ImageType } from '../recipe-import/sniff-image';

export interface PaprikaPhoto {
  readonly bytes: Uint8Array;
  readonly type: ImageType;
}

// Base64 carries three bytes in four characters.
const MAX_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Decode base64 text. Line breaks and spaces, which exports may add, are
 * ignored. Returns null for text that is not base64 or is over the limit.
 */
function decodeBase64(text: string): Uint8Array | null {
  const compact = text.replace(/\s+/g, '');
  if (compact === '' || compact.length > MAX_BASE64_CHARS + 4) return null;
  if (compact.length % 4 !== 0 || !BASE64.test(compact)) return null;
  try {
    const binary = atob(compact);
    if (binary.length > MAX_IMAGE_BYTES) return null;
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    return bytes;
  } catch {
    return null;
  }
}

/**
 * The photo of a parsed `.paprikarecipe` value, or null when it has none or
 * it is not a usable picture. Only an own `photo_data` property is read.
 * Never throws.
 */
export function readPaprikaPhoto(value: unknown): PaprikaPhoto | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  if (!Object.hasOwn(value, 'photo_data')) return null;
  const data = (value as Record<string, unknown>).photo_data;
  if (typeof data !== 'string') return null;
  const bytes = decodeBase64(data);
  if (bytes === null) return null;
  const type = sniffImageType(bytes);
  return type === null ? null : { bytes, type };
}
