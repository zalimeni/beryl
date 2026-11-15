import 'server-only';
import { cookies } from 'next/headers';
import { readAppearance, type Appearance } from './settings';

/** This device's theme and density, read from its cookies for this request. */
export async function getAppearance(): Promise<Appearance> {
  const store = await cookies();
  return readAppearance((name) => store.get(name)?.value);
}
