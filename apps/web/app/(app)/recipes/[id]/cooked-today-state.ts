import type { FormState } from '../../../../lib/forms';

/** What the "Leftovers?" card needs. A subset of `LeftoversPrompt` in lib/plan. */
export interface LeftoversOffer {
  readonly entryId: string;
  readonly recipeTitle: string;
  readonly plannedOn: string;
  readonly days: readonly string[];
  readonly defaultDay: string;
}

/** The result of "Cooked today". A cook of a planned meal may carry the offer. */
export type CookedTodayState = FormState & { readonly leftovers?: LeftoversOffer };
