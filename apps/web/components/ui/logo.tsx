import { GLYPH_PATH, glyphTransform } from '../../lib/brand/icons';
import { cx } from '../../lib/ui/cx';

/**
 * The Beryl logo mark: a small picture, with no name beside it. The app bar
 * puts it at the left of every page.
 *
 * When `public/logo.svg` or `public/logo.png` exists (SVG first), the mark is that image. When it does not, it
 * is a placeholder: the heavy "B" of the install icons on a small tile, drawn
 * inline as SVG with the colour tokens, so it follows the theme. It is not a
 * text wordmark. To change the logo, add the file. No code change is needed.
 * `next.config.ts` checks for the file at build time and passes its address in
 * `NEXT_PUBLIC_LOGO_SRC`.
 *
 * The mark has no alt text. It is decoration inside a link, and the link
 * carries the name ("Beryl, home").
 */
export function LogoMark({
  className,
  src = process.env.NEXT_PUBLIC_LOGO_SRC,
}: {
  className?: string;
  /** The image address. It defaults to the build-time setting. Empty means no image. */
  src?: string;
}) {
  if (src) {
    // A plain img: an SVG needs no resizing, so next/image adds nothing.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={cx('logo-mark logo-image', className)} height={32} />;
  }
  return (
    <svg
      className={cx('logo-mark logo-tile', className)}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
    >
      <rect className="logo-tile-fill" x="3" y="3" width="94" height="94" rx="22" />
      <path
        className="logo-tile-glyph"
        d={GLYPH_PATH}
        transform={glyphTransform(0.66)}
        fillRule="evenodd"
      />
    </svg>
  );
}
