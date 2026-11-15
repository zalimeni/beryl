import sharp from 'sharp';
import { groundColor, markPlacement, type PwaIcon } from './icons';

// Build an install icon from the logo image. It runs at build time, in the
// static icon route, so the work happens once and nothing is drawn per request.
// The sizing rules are pure and live in `icons.ts`.

/** The density to rasterise an SVG at, so it is sharp at the largest icon. */
const SVG_DENSITY = 384;

/**
 * Draw `icon` from the image in `source`: a PNG or an SVG. The mark is scaled
 * to `icon.markScale` of the width, centred, on the icon's ground colour. An
 * icon with a ground has no alpha channel at all, so no pixel is transparent
 * (iOS fills transparency with black). One with no ground keeps the mark's
 * own transparency.
 */
export async function renderLogoIcon(source: Uint8Array, icon: PwaIcon): Promise<Uint8Array> {
  const { inner, offset } = markPlacement(icon.size, icon.markScale);
  const ground = groundColor(icon.ground);

  const mark = await sharp(source, { density: SVG_DENSITY })
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const canvas = sharp({
    create: {
      width: icon.size,
      height: icon.size,
      channels: 4,
      background: ground ?? { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).composite([{ input: mark, left: offset, top: offset }]);

  const image = ground === null ? canvas : canvas.removeAlpha();
  return image.png({ compressionLevel: 9 }).toBuffer();
}
