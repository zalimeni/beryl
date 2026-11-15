import { cx } from '../../lib/ui/cx';

/**
 * The Beryl logo slot, with the name. The name is always shown, as text. When
 * `public/logo.svg` exists, its image shows beside the name. When it does not,
 * the name alone is the wordmark, so Beryl appears once and never twice. To
 * change the logo, add the file. No code change is needed. `next.config.ts`
 * checks for the file at build time and passes its address in
 * `NEXT_PUBLIC_LOGO_SRC`.
 *
 * The image has no alt text, because the name next to it says it already.
 */
export function Logo({
  className,
  src = process.env.NEXT_PUBLIC_LOGO_SRC,
}: {
  className?: string;
  /** The image address. It defaults to the build-time setting. Empty means no image. */
  src?: string;
}) {
  return (
    <span className={cx('logo-lockup', className)}>
      {src ? (
        // A plain img: an SVG needs no resizing, so next/image adds nothing.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="logo-image" height={32} />
      ) : null}
      <span className="logo">Beryl</span>
    </span>
  );
}
