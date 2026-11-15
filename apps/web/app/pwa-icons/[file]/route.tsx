import { notFound } from 'next/navigation';
import { findPwaIcon, PWA_ICONS } from '../../../lib/brand/icons';
import { renderIcon } from '../../../lib/brand/render-icon';

// The icons the web app manifest lists. Each is drawn at build time, because
// the file names are fixed and nothing here reads a request. The proxy skips
// this folder: a browser fetches manifest icons without cookies.
export const dynamicParams = false;

export function generateStaticParams() {
  return PWA_ICONS.map((icon) => ({ file: icon.file }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const icon = findPwaIcon(file);
  if (!icon) notFound();
  return renderIcon(icon.size, icon.maskable);
}
