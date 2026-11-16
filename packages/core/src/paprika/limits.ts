// Limits for a recipe that comes from a Paprika export. The file is untrusted
// input, so every field is capped. The text limits for a title, ingredient
// lines, and steps are the ones the web page import uses (see
// `RECIPE_IMPORT_LIMITS`). These add the ones that belong to this import.

export const PAPRIKA_LIMITS = {
  /**
   * Characters kept from a short field (name, source, address, times,
   * servings) before it is read. Longer text is cut. This bounds the work.
   * The raw limits together keep one recipe small enough to send in a batch.
   */
  rawShort: 2000,
  /** Characters kept from the description before it is read. */
  rawDescription: 10_000,
  /** Characters kept from notes before they are read. */
  rawNotes: 30_000,
  /** Characters kept from the ingredients or the directions before they are read. */
  rawLines: 60_000,
  /** Categories kept from a recipe before they are read. Later ones are dropped. */
  rawCategories: 50,
  /** Characters kept from one category before it is read. */
  rawCategory: 200,
  /** Notes in the editor: up to this many characters. Same as the editor's limit. */
  notes: 10_000,
  /** All ingredient lines together, as the editor's box holds them. */
  ingredientsChars: 20_000,
  /** All steps together, as the editor's box holds them. */
  stepsChars: 20_000,
} as const;
