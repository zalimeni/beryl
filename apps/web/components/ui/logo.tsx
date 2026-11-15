import { cx } from '../../lib/ui/cx';

/**
 * The Beryl logo slot. It shows `public/logo.svg` when that file exists and
 * a plain text wordmark otherwise. To change the logo, add the file. No code
 * change is needed. `next.config.ts` checks for the file at build time and
 * passes its address in `NEXT_PUBLIC_LOGO_SRC`.
 */
export function Logo({ className }: { className?: string }) {
  const src = process.env.NEXT_PUBLIC_LOGO_SRC;
  if (src) {
    // A plain img: an SVG needs no resizing, so next/image adds nothing.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="Beryl" className={cx('logo-image', className)} height={32} />;
  }
  return <span className={cx('logo', className)}>Beryl</span>;
}
