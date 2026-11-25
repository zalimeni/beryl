// Decide what kind of picture a file is from its first bytes. The declared
// content type is never trusted. Only JPEG, PNG, and WebP are accepted, so
// SVG (which can carry script), GIF, and everything else is refused. Pure.

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** The most bytes of a picture the import accepts. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return signature.every((value, at) => bytes[offset + at] === value);
}

/** The picture type of `bytes`, or null when it is not a JPEG, PNG, or WebP. */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, PNG)) return 'image/png';
  // WebP: "RIFF", four size bytes, then "WEBP".
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }
  return null;
}

/** The file extension for a picture type, without the dot. */
export function imageExtension(type: ImageType): 'jpg' | 'png' | 'webp' {
  return type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
}
