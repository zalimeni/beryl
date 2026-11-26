// State shared by the import form and its server action. Pure types and
// constants, safe to import from client code.

import type { RecipeFormValues } from '../validate';

export interface DuplicateRecipe {
  id: string;
  title: string;
  /** A person has edited it since it was imported. See `isEdited`. */
  edited: boolean;
}

/** The result of "Replace" in the "already saved" panel. A success redirects, so only errors come back. */
export type ReplaceFormState =
  { readonly status: 'idle' } | { readonly status: 'error'; readonly message: string };

export const idleReplaceForm: ReplaceFormState = { status: 'idle' };

export type ImportFormState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'error';
      /** What the person typed, so the field can show it again. */
      readonly url: string;
      readonly message: string;
      /** True when the page loaded but held no recipe data. The form offers to add by hand. */
      readonly noRecipe: boolean;
    }
  | {
      readonly status: 'ready';
      readonly url: string;
      /** Counts imports in this form, so the editor starts fresh for each one. */
      readonly attempt: number;
      readonly values: RecipeFormValues;
      readonly warnings: readonly string[];
      /** The page looks paywalled or preview-only. The editor flags the recipe on save. */
      readonly partial: boolean;
      /** The site the recipe was read from. */
      readonly host: string;
      /** Recipes already saved with the same source address. */
      readonly duplicates: readonly DuplicateRecipe[];
      /** The page's picture address, kept for the save to fetch. Never shown or loaded. */
      readonly imageUrl: string | null;
      /** The id of this import in the log. The saved recipe is logged under it. */
      readonly runId: string;
      /** The reader view of the page, kept as the recipe's source data when it is saved. */
      readonly source: string;
    };

export const idleImportForm: ImportFormState = { status: 'idle' };
