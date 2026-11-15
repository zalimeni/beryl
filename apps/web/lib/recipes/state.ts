// State shared by the editor form and its server action. Pure types and
// constants, safe to import from client code.

import type { FieldErrors, RecipeFormValues } from './validate';

export type RecipeFormState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly fieldErrors: FieldErrors;
      /** What the person typed, so the form can show it again. */
      readonly values: RecipeFormValues;
    };

export const idleRecipeForm: RecipeFormState = { status: 'idle' };
