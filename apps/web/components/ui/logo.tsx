import { GLYPH_PATH, glyphTransform } from '../../lib/brand/icons';
import { cookSrc, parseCookSources, type CookPose } from '../../lib/brand/logo-file';
import { cx } from '../../lib/ui/cx';

/**
 * The Beryl logo mark: a small picture, with no name beside it. The app bar
 * puts it at the left of every page.
 *
 * The mark is `public/logo-mark.svg` or `logo-mark.png` (SVG first), else the
 * full badge `logo.svg` or `logo.png`. When none exists, it is a placeholder:
 * the heavy "B" of the install icons on a small tile, drawn inline as SVG
 * with the colour tokens, so it follows the theme. It is not a text wordmark.
 * To change the logo, add the file. No code change is needed.
 * `next.config.ts` checks for the files at build time (`lib/brand/logo-file.ts`)
 * and passes the mark's address in `NEXT_PUBLIC_LOGO_MARK_SRC`.
 *
 * The mark has no alt text. It is decoration inside a link, and the link
 * carries the name ("Beryl, home").
 */
export function LogoMark({
  className,
  src = process.env.NEXT_PUBLIC_LOGO_MARK_SRC,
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

/**
 * The rolling-pin badge: the owner's full logo, for a large place such as the
 * top of the sign-in page, and small on the About page. Use `LogoMark` for the
 * app bar and anything under about 48px: the badge's fine detail is lost there.
 *
 * It is `public/logo.svg` or `logo.png`, else the mark. When there is no image
 * it draws nothing, because the app bar already shows the placeholder. The
 * picture is decoration: the page names the app, so the alt text is empty.
 */
export function LogoBadge({
  className,
  size = 160,
  src = process.env.NEXT_PUBLIC_LOGO_SRC,
}: {
  className?: string;
  /** The side in pixels. */
  size?: number;
  /** The image address. It defaults to the build-time setting. Empty means no image. */
  src?: string;
}) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cx('logo-badge', className)} width={size} height={size} />
  );
}

/**
 * The "empty counter" bust: the cook, head and shoulders. It is the picture
 * for "nothing here" moments (not found, no access, an empty list) and for
 * the voiced invitations to make something new. In the dark theme a soft
 * cream disc sits behind it, in CSS, so the navy outline reads.
 *
 * It is `public/logo-bust.svg` or `.png`, else the badge, else the mark. With
 * no image it draws nothing. The picture is decoration, so the alt text is
 * empty.
 */
export function LogoBust({
  className,
  size = 128,
  src = process.env.NEXT_PUBLIC_LOGO_BUST_SRC,
}: {
  className?: string;
  /** The side in pixels. About 120 to 160 suits an empty state. */
  size?: number;
  /** The image address. It defaults to the build-time setting. Empty means no image. */
  src?: string;
}) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cx('logo-bust', className)} width={size} height={size} />
  );
}

const COOK_SOURCES = parseCookSources(process.env.NEXT_PUBLIC_COOK_SRCS);

/**
 * The cook in a pose: `notepad`, `worried`, `thumbs-up`, `book`, `sheet`, or
 * `welcome`. It looks like `LogoBust` (same classes, sizes, empty alt, and the
 * cream disc in the dark theme) and takes its place where a pose fits the
 * moment. It is `public/cook-<pose>.svg` or `.png`. With no file for the pose it
 * shows the bust, and with no bust it draws nothing. Use one only in an empty,
 * error, or success panel, at most one on a page view, never in the app bar, a
 * page header, or the grocery list. See "Logo and the cook"
 * in docs/design.md for which pose goes where.
 */
export function CookPicture({
  pose,
  className,
  size = 128,
  src,
  bustSrc = process.env.NEXT_PUBLIC_LOGO_BUST_SRC,
}: {
  pose: CookPose;
  className?: string;
  /** The side in pixels. About 120 to 160 suits an empty state, 72 a result panel. */
  size?: number;
  /** The image address. It defaults to the build-time setting. Empty means no image. */
  src?: string;
  /** The address to use when the pose has no file. */
  bustSrc?: string;
}) {
  const address = src ?? cookSrc(pose, COOK_SOURCES, bustSrc ?? '');
  if (!address) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={address}
      alt=""
      className={cx('logo-bust', className)}
      data-pose={pose}
      width={size}
      height={size}
    />
  );
}
