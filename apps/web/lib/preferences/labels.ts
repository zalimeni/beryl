import type { PreferenceRuleType } from '../supabase/types/preferences';

/** Plain-words labels for each rule type. */
export const RULE_TYPE_LABELS: Readonly<Record<PreferenceRuleType, string>> = {
  reduce: 'Use less of it',
  avoid_as_main: 'Avoid as the main ingredient',
};

export const NOTE_EXPIRY_LABELS = {
  this_week: 'This week',
  next_week: 'Next week',
} as const;
