import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../../components/site-header';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { createPreferencesClient } from '../../../lib/preferences/client';
import { supportedTimeZones } from '@beryl/core';
import { HouseholdForm, TIME_ZONE_LIST_ID, type HouseholdFormValues } from './household-form';

export const metadata: Metadata = { title: 'Household · Beryl' };

const text = (value: number | null) => (value === null ? '' : String(value));

export default async function HouseholdPage() {
  // Convenience check. RLS returns no row to any other role.
  const member = await requireRole(['admin', 'editor']);

  const supabase = await createPreferencesClient();
  const { data: settings, error } = await supabase
    .from('household_settings')
    .select('*')
    .maybeSingle();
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
        optionCount: String(settings.option_count),
        recencyWindowDays: String(settings.recency_window_days),
      }
    : null;

  return (
    <>
      <SiteHeader role={member.role} />
      <Page title="Household">
        <p>
          <Link href="/settings" className="link-block">
            Settings
          </Link>
        </p>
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
      </Page>
    </>
  );
}
