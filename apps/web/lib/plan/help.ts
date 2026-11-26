// Help text for the meal kinds on the plan picker. Pure.
//
// The rules here are the rules in the code, written down. A kind is only a
// label on the planned meal (`plan_entries.slot`). Counting, suggestions, and
// cooking do not look at it. Nothing links a leftover to the dinner it came
// from, or a frozen meal to the day it was made. See docs/plan.md, "Meal kinds".

import type { PlanSlot } from './options';

export interface KindHelp {
  /** One plain line beside the choice. */
  readonly hint: string;
  /** The label for the info button, so a screen reader says which one. */
  readonly buttonLabel: string;
  /** What the sheet says, one paragraph each. */
  readonly sheet: readonly string[];
}

/** Help for the kinds that need it. A weeknight meal needs none. */
export const KIND_HELP: Readonly<Partial<Record<PlanSlot, KindHelp>>> = {
  prep_session: {
    hint: 'A recipe cooked ahead, in a batch.',
    buttonLabel: 'About prep sessions',
    sheet: [
      'A prep session is a recipe you cook ahead of the week. It is planned and cooked like any other meal.',
      'It counts as one planned meal. Cooked marks it done, and then it counts as a cook of that recipe, so the recipe moves down the suggestions.',
      'Beryl does not link a prep session to the dinners made from it. Plan each of those as a meal of its own.',
    ],
  },
  leftovers: {
    hint: 'A meal made from food left over earlier.',
    buttonLabel: 'About leftovers',
    sheet: [
      'Waste not, want not. Plan leftovers on the day you eat them, with the recipe they came from, or write what they are in the box at the bottom, such as a restaurant meal.',
      'Leftovers are not a cook. They have no Cooked button, they are not counted as planned or missed cooking, and the recipe stays where it is in the suggestions.',
      'Beryl does not link leftovers to the dinner they came from. Cooking, swapping, or removing that dinner leaves the leftovers as they are.',
    ],
  },
  frozen: {
    hint: 'A meal prepped or bought outside the week plan.',
    buttonLabel: 'About frozen meals',
    sheet: [
      'A frozen meal is something prepped or bought outside the planning cycle, such as a batch from the freezer. Pick any recipe, or write what it is.',
      'A frozen meal with a recipe counts as one planned meal. Cooked marks it eaten, and then it counts as a cook of that recipe, so the recipe moves down the suggestions. A frozen meal written as text is not a recipe, so it is left out of the counts.',
      'Beryl does not link a frozen meal to the day it was made or bought. It is a meal of its own.',
    ],
  },
};
