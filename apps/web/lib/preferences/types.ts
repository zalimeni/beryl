import type { Enums, Tables } from '../supabase/database.types';

// Names for the generated preference types. Regenerate them with
// `pnpm db:types`; do not write types by hand.

export type PreferenceRuleType = Enums<'preference_rule_type'>;

/**
 * A row of the `active_preference_notes` view. The view selects every
 * column of `preference_notes`, but Postgres reports view columns as
 * nullable, so the table's row type is the true shape.
 */
export type ActivePreferenceNoteRow = Tables<'preference_notes'>;
