// The order a day lists its plan rows. Pure.

import type { RecipeCourse } from '@beryl/core';
import { extraRank } from './meals';
import { slotOrder, type PlanSlot } from './options';

export interface Sortable {
  readonly plannedOn: string;
  readonly slot: PlanSlot;
  readonly recipeId: string | null;
  readonly recipeTitle: string;
  readonly courses: readonly RecipeCourse[];
  readonly mealId: string | null;
}

/** By day, kind, then recipes before notes, extras by course, and title. */
export function byDaySlotTitle(a: Sortable, b: Sortable): number {
  return (
    a.plannedOn.localeCompare(b.plannedOn) ||
    slotOrder(a.slot) - slotOrder(b.slot) ||
    // Notes come after recipes within a kind.
    Number(a.recipeId === null) - Number(b.recipeId === null) ||
    extraRank(a.courses) * Number(a.mealId !== null) -
      extraRank(b.courses) * Number(b.mealId !== null) ||
    a.recipeTitle.localeCompare(b.recipeTitle)
  );
}
