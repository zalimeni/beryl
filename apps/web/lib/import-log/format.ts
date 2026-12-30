// Plain words for the import log. Pure. Labels and counts stay plain: see
// docs/voice.md ("Where she does not").

export type RunSource = 'link' | 'paprika' | 'instagram' | 'shared';

export const SOURCE_LABELS: Readonly<Record<RunSource, string>> = {
  link: 'Link',
  paprika: 'Paprika file',
  instagram: 'Instagram collection',
  shared: 'Shared link',
};

/** One run as the log page shows it. */
export interface RunSummary {
  id: string;
  source: RunSource;
  /** A site host, or null. */
  label: string | null;
  createdAt: string;
  /** The member's name, "You", or null when it is not known. */
  who: string | null;
  /** Recipes the run created, including any deleted since. */
  created: number;
  /** Created recipes still in the book. */
  createdLeft: number;
  replaced: number;
  undoneAt: string | null;
  removedCount: number | null;
  keptCount: number | null;
  removedIngredients: number | null;
  /** Set for a background import that has not finished. */
  unfinished?: { state: 'running' | 'stopped'; done: number; total: number } | null;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The run's title: "Link: example.com" or "Paprika file". */
export function runTitle(run: Pick<RunSummary, 'source' | 'label'>): string {
  const name = SOURCE_LABELS[run.source];
  return run.label === null ? name : `${name}: ${run.label}`;
}

/** What the run did, as short plain lines. */
export function runCounts(run: Pick<RunSummary, 'created' | 'replaced'>): string[] {
  const lines: string[] = [];
  if (run.created > 0) lines.push(`${plural(run.created, 'recipe', 'recipes')} added`);
  if (run.replaced > 0) {
    lines.push(`${plural(run.replaced, 'recipe', 'recipes')} replaced, cannot be undone`);
  }
  if (lines.length === 0) lines.push('Nothing was saved');
  return lines;
}

/** True when undo may still remove something: a created recipe is still in the book. */
export function canUndo(run: Pick<RunSummary, 'createdLeft'>): boolean {
  return run.createdLeft > 0;
}

/** What the last undo did, or null if the run was never undone. */
export function undoneLine(
  run: Pick<RunSummary, 'undoneAt' | 'removedCount' | 'keptCount' | 'removedIngredients'>,
): string | null {
  if (run.undoneAt === null) return null;
  const parts = [`${plural(run.removedCount ?? 0, 'recipe', 'recipes')} removed`];
  if ((run.keptCount ?? 0) > 0) parts.push(`${run.keptCount} kept because they changed`);
  if ((run.removedIngredients ?? 0) > 0) {
    parts.push(`${plural(run.removedIngredients ?? 0, 'ingredient', 'ingredients')} removed`);
  }
  return `Undone: ${parts.join(', ')}`;
}

export const REASON_LABELS: Readonly<Record<string, string>> = {
  edited: 'edited since',
  replaced_later: 'replaced by a later import',
};

/** The sentence on the confirm step: what pressing the button deletes. */
export function confirmLine(preview: {
  delete: number;
  plan_entries: number;
  cooked_meals: number;
  ingredients: number;
}): string {
  const parts = [plural(preview.delete, 'recipe', 'recipes')];
  if (preview.plan_entries > 0) {
    parts.push(plural(preview.plan_entries, 'planned meal', 'planned meals'));
  }
  if (preview.cooked_meals > 0) {
    parts.push(plural(preview.cooked_meals, 'cooked meal', 'cooked meals'));
  }
  if (preview.ingredients > 0) {
    parts.push(plural(preview.ingredients, 'catalog ingredient', 'catalog ingredients'));
  }
  return `This deletes ${parts.join(', ')}.`;
}
