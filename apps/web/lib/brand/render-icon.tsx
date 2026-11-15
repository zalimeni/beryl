import { ImageResponse } from 'next/og';
import { BRAND_COLORS } from './colors';
import { GLYPH_PATH, glyphScale, glyphTransform } from './icons';

/**
 * Draw a placeholder app icon: a heavy "B" in the accent colour with a
 * charcoal outline, on the aqua band colour. No mascot. It is drawn as SVG
 * shapes, so it needs no font and works at build time with no network. When
 * a logo file exists, the icon route builds the icons from it instead and
 * does not call this (see `render-logo-icon.ts`).
 */
export function renderIcon(size: number, maskable: boolean): ImageResponse {
  return new ImageResponse(
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <rect width="100" height="100" fill={BRAND_COLORS.lightBand} />
      <path
        d={GLYPH_PATH}
        transform={glyphTransform(glyphScale(maskable))}
        fill={BRAND_COLORS.accent}
        fillRule="evenodd"
        stroke={BRAND_COLORS.outline}
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>,
    { width: size, height: size },
  );
}
