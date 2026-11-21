import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { notFound } from 'next/navigation';
import { ALL_ICONS, findIcon, fromIconSource } from '../../../lib/brand/icons';
import { renderIcon } from '../../../lib/brand/render-icon';
import { renderLogoIcon } from '../../../lib/brand/render-logo-icon';

// The icons the web app manifest and the page head list. Each is built at
// build time, because the file names are fixed and nothing here reads a
// request. With a logo file in `public/` they are made from it. Without one,
// they are the placeholder B. The proxy skips this folder: a browser fetches
// manifest icons without cookies.
export const dynamicParams = false;

export function generateStaticParams() {
  return ALL_ICONS.map((icon) => ({ file: icon.file }));
}

/**
 * The file for a build-time setting, or null. `next.config.ts` chose it. The
 * address is the file's name under `public/`.
 */
function logoFile(src: string | undefined): string | null {
  if (!src) return null;
  const path = join(process.cwd(), 'public', src);
  return existsSync(/* turbopackIgnore: true */ path) ? path : null;
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const icon = findIcon(file);
  if (!icon) notFound();

  // The full-size icons come from the Home Screen icon source when there is
  // one. The tab icons, and every icon without one, come from the mark.
  const iconSourceSpec = fromIconSource(icon);
  const iconPath = iconSourceSpec ? logoFile(process.env.NEXT_PUBLIC_LOGO_ICON_SRC) : null;
  const path = iconPath ?? logoFile(process.env.NEXT_PUBLIC_LOGO_MARK_SRC);
  if (path === null) return renderIcon(icon.size, icon.maskable);

  const spec = iconPath !== null && iconSourceSpec ? iconSourceSpec : icon;
  const png = await renderLogoIcon(readFileSync(/* turbopackIgnore: true */ path), spec);
  return new Response(Buffer.from(png), { headers: { 'content-type': 'image/png' } });
}
