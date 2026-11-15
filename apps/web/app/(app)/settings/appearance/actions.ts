'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  appearanceCookieOptions,
  DENSITY_COOKIE,
  parseDensity,
  parseTheme,
  THEME_COOKIE,
} from '../../../../lib/appearance/settings';

/**
 * Save this device's theme and density in two cookies, then go back to the
 * form. It works without JavaScript: the form is a plain POST. Unknown
 * values become the defaults, so a forged request cannot store anything else.
 * There is no role check: these are device choices, not household data.
 */
export async function saveAppearance(formData: FormData): Promise<void> {
  const store = await cookies();
  const options = appearanceCookieOptions(process.env.NODE_ENV === 'production');
  store.set(THEME_COOKIE, parseTheme(formData.get('theme')), options);
  store.set(DENSITY_COOKIE, parseDensity(formData.get('density')), options);
  redirect('/settings/appearance?saved=1');
}
