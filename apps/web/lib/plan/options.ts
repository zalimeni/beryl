// Meal kinds on the plan, with their labels. Pure.

import type { Database } from '../supabase/database.types';

export type PlanSlot = Database['public']['Enums']['plan_slot'];

/** In the order the day lists them and the picker offers them. */
export const PLAN_SLOTS = [
  'weeknight_meal',
  'prep_session',
  'leftovers',
  'frozen',
] as const satisfies readonly PlanSlot[];

export const SLOT_LABELS: Readonly<Record<PlanSlot, string>> = {
  weeknight_meal: 'Weeknight meal',
  prep_session: 'Prep session',
  leftovers: 'Leftovers',
  frozen: 'Frozen',
};

export function isPlanSlot(value: unknown): value is PlanSlot {
  return typeof value === 'string' && (PLAN_SLOTS as readonly string[]).includes(value);
}

/** Sort key for a slot, so a day lists its meals in `PLAN_SLOTS` order. */
export function slotOrder(slot: PlanSlot): number {
  return PLAN_SLOTS.indexOf(slot);
}
