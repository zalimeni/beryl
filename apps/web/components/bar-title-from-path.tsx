'use client';

import { usePathname } from 'next/navigation';
import { barTitleFor } from '../lib/nav/bar-title';
import { pathSegments } from '../lib/nav/route-match';
import { BarTitle } from './bar-title';

/**
 * The bar title for the page being opened, read from the path. The title
 * slot's loading state draws it, so a tap shows the new title at once, and
 * the last page's title never stays in the bar. The map is pure and needs no
 * data. A page whose title comes from data shows only its section name here.
 */
export function BarTitleFromPath() {
  const title = barTitleFor(pathSegments(usePathname()));
  return title ? <BarTitle title={title} /> : null;
}
