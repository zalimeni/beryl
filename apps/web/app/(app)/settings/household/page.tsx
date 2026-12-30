import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { createPreferencesClient } from '../../../../lib/preferences/client';
import { supportedTimeZones } from '@beryl/core';
import {
  deletedLines,
  KEPT_LINES,
  tryLoadResetCounts,
  UNCOUNTED_LINES,
} from '../../../../lib/household/reset-counts';
import { ResetSection } from './reset-section';
import { HouseholdForm, TIME_ZONE_LIST_ID, type HouseholdFormValues } from './household-form';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Household · Beryl' };

const text = (value: number | null) => (value === null ? '' : String(value));

export default async function HouseholdPage() {
  const supabase = await createPreferencesClient();
  // The role check is a convenience: RLS returns no row to any other role. It
  // runs together with the query, and a redirect drops the result.
  const [member, { data: settings, error }] = await Promise.all([
    requireRole(['admin', 'editor']),
    supabase.from('household_settings').select('*').maybeSingle(),
  ]);
  if (error) {
    throw new Error('load household settings', { cause: error });
  }

  const saved: HouseholdFormValues | null = settings
    ? {
        adults: text(settings.adults),
        children: text(settings.children),
        minServings: text(settings.min_servings),
        activeMinutesLimit: text(settings.active_minutes_limit),
        cookingDays: settings.cooking_days,
        planningDay: text(settings.planning_day),
        timezone: settings.timezone ?? '',
        timezoneFromBrowser: settings.timezone !== null && settings.timezone_source === 'browser',
        optionCount: String(settings.option_count),
        recencyWindowDays: String(settings.recency_window_days),
        stockCheckDays: String(settings.stock_check_days),
        askLeftovers: settings.ask_leftovers,
        stockMode: settings.stock_mode,
      }
    : null;

  // Only an admin sees the reset section. The database function refuses anyone else.
  let resetLines: readonly string[] | null = null;
  if (member.role === 'admin') {
    const counts = await tryLoadResetCounts(supabase);
    resetLines = counts ? deletedLines(counts) : UNCOUNTED_LINES;
  }

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>
        These settings guide which recipes are suggested. Leave a field empty to leave it unset.
      </p>
      {saved ? (
        <>
          <datalist id={TIME_ZONE_LIST_ID}>
            {supportedTimeZones().map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <HouseholdForm saved={saved} />
        </>
      ) : (
        <p className="error" role="alert">
          The household settings row is missing. Check that the latest database migration has been
          applied.
        </p>
      )}
      {resetLines ? <ResetSection deleted={resetLines} kept={KEPT_LINES} /> : null}
    </Page>
  );
}
