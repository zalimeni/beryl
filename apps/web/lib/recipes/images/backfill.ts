import 'server-only';
import { createRecipesClient } from '../db';
import { fetchPictureFromLink } from './replace';

// The one-off "fetch pictures" run for recipes saved before pictures existed.
// It works on recipes that have a web link and no picture, a few at a time,
// in the order of their ids. Each run says where it stopped, so the next run
// can carry on after it instead of trying the same failures again.

export const BACKFILL_LIMITS = {
  /** The choices on the form. The server accepts only these. */
  perRun: [5, 10, 20],
  defaultPerRun: 10,
  /**
   * Stop starting new recipes after this long. The page has `maxDuration`
   * 60 s, and one recipe takes up to 8 s for the page, 8 s for the picture,
   * and a few seconds for sharp and storage, so a recipe started before 30 s
   * still ends inside the limit.
   */
  budgetMs: 30_000,
} as const;

export interface BackfillSummary {
  /** Recipes tried in this run. */
  tried: number;
  /** Recipes that now have a picture. */
  added: number;
  /** Recipes with a link and no picture that are still left, after this run's last id. Null when it could not be counted. */
  remaining: number | null;
  /** The id to carry on after, or null when the run reached the end. */
  nextAfter: string | null;
}

export function parsePerRun(raw: unknown): number {
  const value = Number(raw);
  return (BACKFILL_LIMITS.perRun as readonly number[]).includes(value)
    ? value
    : BACKFILL_LIMITS.defaultPerRun;
}

type Client = Awaited<ReturnType<typeof createRecipesClient>>;

function candidates(supabase: Client) {
  return supabase
    .from('recipes')
    .select('id', { count: 'exact' })
    .is('image_path', null)
    .ilike('source_url', 'http%');
}

/** How many recipes have a web link and no picture. Null when it cannot be counted. */
export async function countPictureCandidates(supabase: Client): Promise<number | null> {
  const { count, error } = await candidates(supabase).limit(1);
  return error ? null : count;
}

export interface BackfillDeps {
  now?: () => number;
  fetchOne?: typeof fetchPictureFromLink;
}

/**
 * Try up to `limit` recipes. A recipe whose page has no usable picture is
 * simply skipped. Returns null when the list could not be read.
 */
export async function backfillPictures(
  supabase: Client,
  limit: number,
  after: string | null,
  deps: BackfillDeps = {},
): Promise<BackfillSummary | null> {
  const now = deps.now ?? Date.now;
  const fetchOne = deps.fetchOne ?? fetchPictureFromLink;
  let query = candidates(supabase).order('id').limit(limit);
  if (after !== null) query = query.gt('id', after);
  const { data, error } = await query;
  if (error || !data) {
    console.error('picture backfill list failed', { code: error?.code });
    return null;
  }
  const started = now();
  let tried = 0;
  let added = 0;
  let last: string | null = null;
  for (const { id } of data) {
    if (now() - started > BACKFILL_LIMITS.budgetMs) break;
    const outcome = await fetchOne(supabase, id, undefined, { onlyIfNone: true });
    tried += 1;
    last = id;
    if (outcome.ok) added += 1;
  }
  const stopped = last ?? after;
  let rest = candidates(supabase).limit(1);
  if (stopped !== null) rest = rest.gt('id', stopped);
  const { count, error: countError } = await rest;
  // A failed count is unknown, not zero: keep the cursor so the run can go on.
  if (countError || count === null) return { tried, added, remaining: null, nextAfter: stopped };
  return { tried, added, remaining: count, nextAfter: count > 0 ? stopped : null };
}
