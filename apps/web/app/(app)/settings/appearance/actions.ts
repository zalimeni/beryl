'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  appearanceCookieOptions,
  DENSITY_COOKIE,
  readAppearanceForm,
  THEME_COOKIE,
} from '../../../../lib/appearance/settings';

// These actions save this device's theme and density in two cookies. They
// have no role check: the choices are for this device, not household data.
// Unknown values become the defaults, so a forged request cannot store
// anything else.

async function storeAppearance(formData: FormData): Promise<void> {
  const { theme, density } = readAppearanceForm((name) => formData.get(name));
  const store = await cookies();
  const options = appearanceCookieOptions(process.env.NODE_ENV === 'production');
  store.set(THEME_COOKIE, theme, options);
  store.set(DENSITY_COOKIE, density, options);
}

/**
 * Save the choices, then go back to the form. This is what the form posts to
 * without JavaScript: a plain POST and a redirect.
 */
export async function saveAppearance(formData: FormData): Promise<void> {
  await storeAppearance(formData);
  redirect('/settings/appearance?saved=1');
}

/**
 * Save the choices and stay on the page. The form calls this when JavaScript
 * runs, each time a choice changes, so there is no Save step. It returns
 * rather than redirecting, because the page already shows the choice.
 */
export async function saveAppearanceInPlace(formData: FormData): Promise<{ ok: boolean }> {
  await storeAppearance(formData);
  return { ok: true };
}
