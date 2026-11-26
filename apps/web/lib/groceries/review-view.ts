// Words and small rules for the review checklist. Pure.

import type { DraftGroup, GroceryBuyAs, GroupChoice } from '@beryl/core';
import { groupId } from '@beryl/core';

export const KIND_LABELS: Readonly<Record<GroceryBuyAs, string>> = {
  pantry: 'Pantry',
  whole: 'Whole',
  measured: 'Measured',
};

/** "Cumin, 1 tsp needed. Have it?" or "Cumin. Have it?" when no amount is known. */
export function pantryNeeded(g: Pick<DraftGroup, 'name' | 'amountText'>): string {
  return g.amountText ? `${g.name}, ${g.amountText} needed. Have it?` : `${g.name}. Have it?`;
}

/** The flag for an ingredient that two recipes buy differently. */
export function conflictNote(name: string): string {
  return `${name}: two recipes buy this differently.`;
}

/** What the page tells the person about a group that an open line already covers. */
export function existingNote(g: Pick<DraftGroup, 'existing'>): string | null {
  switch (g.existing?.action) {
    case 'already-on-list':
      return 'Already on the list.';
    case 'merge':
      return 'Adds to a line that is waiting to go.';
    default:
      return null;
  }
}

/**
 * What the form sends for each group: the tick, "include amount", and the
 * amount text only when the person changed it. `stockTicks` holds the tick
 * that a kept stock answer gives a group (#376); the person's own tick wins.
 */
export function collectChoices(
  draft: readonly DraftGroup[],
  edits: Readonly<Record<string, Partial<GroupChoice> | undefined>>,
  stockTicks: Readonly<Record<string, boolean | undefined>> = {},
): Record<string, GroupChoice> {
  const out: Record<string, GroupChoice> = {};
  for (const g of draft) {
    const id = groupId(g);
    const e = edits[id];
    const text = e?.amountText;
    out[id] = {
      ticked: e?.ticked ?? stockTicks[id] ?? g.ticked,
      includeAmount: e?.includeAmount ?? false,
      amountText: typeof text === 'string' && text !== (g.amountText ?? '') ? text : null,
    };
  }
  return out;
}

/** Why "Send to list" cannot be pressed yet, or null when it can. */
export function sendBlockedReason(
  draft: readonly DraftGroup[],
  choices: Readonly<Record<string, GroupChoice>>,
): string | null {
  const ticked = draft.filter((g) => choices[groupId(g)]?.ticked);
  if (ticked.some((g) => g.buyAs === null)) {
    return 'Pick a kind for each ticked item under Not sure, or untick it.';
  }
  if (ticked.length === 0) return 'Tick at least one item to send.';
  return null;
}
