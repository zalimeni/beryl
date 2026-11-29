import 'server-only';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { MAX_UPLOAD_BYTES } from './paths';

// Make the files we store from the bytes we fetched. Every picture is read
// and written again, so what is stored is a fresh WebP that we made, never
// the bytes a site sent: metadata (EXIF, GPS) is dropped, an animation keeps
// its first frame only, and a file that is not really a picture fails here.
//
// sharp is the image library Next.js already uses, and it runs on Vercel.

export const IMAGE_SIZES = {
  /** The recipe page: at most this wide. A smaller picture is not enlarged. */
  pageWidth: 800,
  /** The list: a square of this many pixels, for a 64 pixel tile on a sharp screen. */
  thumbSize: 160,
  /** The most pixels sharp reads, so a small file cannot unpack to a huge one. */
  maxInputPixels: 40_000_000,
} as const;

/**
 * The most bytes a stored picture may have, after the re-encode. The same rule
 * for an upload and for a picture fetched from the web.
 */
export const MAX_STORED_BYTES = MAX_UPLOAD_BYTES;

const ACCEPTED_FORMATS: ReadonlySet<string> = new Set(['jpeg', 'png', 'webp']);

export interface PreparedImage {
  /** The page-size WebP. */
  main: Buffer;
  /** The square list thumbnail, WebP. */
  thumb: Buffer;
  /** SHA-256 of `main`, in hex. Part of the file name. */
  hash: string;
}

/**
 * Re-encode a picture, from an upload or a fetch: the same size and format
 * rules for both. Returns null when it cannot be read, or when the result is
 * still over `maxStoredBytes`. Never throws.
 */
export async function prepareImage(
  bytes: Uint8Array,
  maxStoredBytes: number = MAX_STORED_BYTES,
): Promise<PreparedImage | null> {
  try {
    const options = { limitInputPixels: IMAGE_SIZES.maxInputPixels, failOn: 'error' } as const;
    // sharp can also read SVG and other formats. Only the three we accept
    // may go on, whatever the bytes before it said. The pixel limit is
    // checked here as well, before any decoding.
    const meta = await sharp(bytes, options).metadata();
    if (meta.format === undefined || !ACCEPTED_FORMATS.has(meta.format)) return null;
    if ((meta.width ?? 0) * (meta.height ?? 0) > IMAGE_SIZES.maxInputPixels) return null;
    const source = () =>
      sharp(bytes, options)
        // Turn the picture the way its orientation tag says, then the tag is dropped.
        .rotate();
    const [main, thumb] = await Promise.all([
      source()
        .resize({ width: IMAGE_SIZES.pageWidth, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer(),
      source()
        .resize(IMAGE_SIZES.thumbSize, IMAGE_SIZES.thumbSize, { fit: 'cover' })
        .webp({ quality: 75 })
        .toBuffer(),
    ]);
    if (main.length > maxStoredBytes || thumb.length > maxStoredBytes) return null;
    return { main, thumb, hash: createHash('sha256').update(main).digest('hex') };
  } catch {
    return null;
  }
}
