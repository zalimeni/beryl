import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { readAppearance, type Appearance } from './settings';

/**
 * This device's theme and density, read from its cookies. Cached for one
 * request, so the root layout and a page that needs the density share one read.
 */
export const getAppearance = cache(async (): Promise<Appearance> => {
  const store = await cookies();
  return readAppearance((name) => store.get(name)?.value);
});
