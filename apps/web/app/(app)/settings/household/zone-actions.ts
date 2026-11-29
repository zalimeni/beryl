'use server';

import { revalidatePath } from 'next/cache';
import { getViewer } from '../../../../lib/auth/session';
import { createPreferencesClient } from '../../../../lib/preferences/client';
import { fillEmptyTimeZone, type FillTimeZoneResult } from '../../../../lib/preferences/time-zone';

/**
 * Fill the household time zone from the browser's, once. It changes nothing
 * unless the zone is empty and nobody has chosen a value. The role comes from
 * the verified session, not from the request. It does not redirect: it runs
 * quietly in the background of every page.
 */
export async function fillTimeZoneFromBrowser(zone: string): Promise<FillTimeZoneResult> {
  const viewer = await getViewer();
  const supabase = await createPreferencesClient();
  const result = await fillEmptyTimeZone(
    supabase,
    viewer.kind === 'member' ? viewer.role : null,
    zone,
  );
  if (result === 'filled') {
    // "Today" changes at once, so every page reads the new zone.
    revalidatePath('/', 'layout');
  }
  return result;
}
