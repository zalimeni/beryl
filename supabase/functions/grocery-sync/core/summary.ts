// GENERATED from packages/core/src/groceries/summary.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The short text the Shortcut shows in a notification after each call. Pure.

function items(n: number): string {
  return n === 1 ? '1 item' : `${n} items`;
}

// Plain text for a phone notification (docs/voice.md).

/** What a v2 push reports, as the database returns it. */
export interface PushCountsV2 {
  delivered: number;
  bought: number;
  removed: number;
  open: number;
}

/** One line for a v2 pull: "Beryl: 3 to add." or "Beryl: nothing to add." */
export function pullSummaryV2(count: number, more: boolean): string {
  if (count === 0) return 'Beryl: nothing to add.';
  return more ? `Beryl: ${count} to add, and more waiting.` : `Beryl: ${count} to add.`;
}

/**
 * One line for a v2 push. The acknowledge-only form says how many lines were
 * added and how many are on the list, for example "Beryl: 3 added. 5 on the
 * list." or "Beryl: nothing new. 5 on the list." A full push names the
 * changes that are not zero first, for example "Beryl: 1 bought, 2 removed.
 * 4 on the list."
 */
export function pushSummaryV2(counts: PushCountsV2, ackOnly: boolean, skipped = 0): string {
  const onList = `${counts.open} on the list.`;
  if (ackOnly) {
    return counts.delivered > 0
      ? `Beryl: ${counts.delivered} added. ${onList}`
      : `Beryl: nothing new. ${onList}`;
  }

  const parts: string[] = [];
  if (counts.bought > 0) parts.push(`${counts.bought} bought`);
  if (counts.removed > 0) parts.push(`${counts.removed} removed`);
  if (counts.delivered > 0) parts.push(`${counts.delivered} added`);
  const changes = parts.length === 0 ? '' : `${parts.join(', ')}. `;
  const skip =
    skipped === 0
      ? ''
      : ` ${items(skipped)} had no title and ${skipped === 1 ? 'was' : 'were'} skipped.`;
  return `Beryl: ${changes}${onList}${skip}`;
}
