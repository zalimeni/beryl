/** The word a person types to enable the reset button. Case matters. */
export const RESET_WORD = 'RESET';

/** The name of the confirm field in the form. */
export const RESET_FIELD = 'confirm';

/** The name of the "also reset the catalog" checkbox. Unticked by default. */
export const RESET_CATALOG_FIELD = 'resetCatalog';

/** True only when the catalog box was ticked. Anything else is false. */
export function wantsCatalogReset(formData: FormData): boolean {
  return formData.get(RESET_CATALOG_FIELD) === 'on';
}

/** True only for the exact word. The button and the server action both use this. */
export function isResetConfirmed(typed: string): boolean {
  return typed === RESET_WORD;
}

/** Read the confirm field from a submitted form. */
export function isResetFormConfirmed(formData: FormData): boolean {
  const value = formData.get(RESET_FIELD);
  return typeof value === 'string' && isResetConfirmed(value);
}
