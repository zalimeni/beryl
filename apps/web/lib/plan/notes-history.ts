import 'server-only';
import { createClient } from '../supabase/server';
import type { EarlierNote } from './notes';

/** How many earlier notes are read. Newest first, as the signed-in user. */
const HISTORY_ROWS = 500;

/** Earlier notes, newest first. Row-level security applies. */
export async function loadEarlierNotes(): Promise<EarlierNote[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('plan_entries')
    .select('note, planned_on')
    .not('note', 'is', null)
    .order('planned_on', { ascending: false })
    .limit(HISTORY_ROWS);
  if (error) throw new Error('load earlier notes', { cause: error });
  return data.flatMap((row) =>
    row.note === null ? [] : [{ note: row.note, plannedOn: row.planned_on }],
  );
}
