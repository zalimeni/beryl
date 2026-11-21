// The hidden field that carries "read from a preview-only page" from the
// import review to the save. Pure constants, safe to import from client code.

export const INCOMPLETE_FIELD = 'incomplete';
export const INCOMPLETE_PREVIEW = 'preview';

/** Whether a posted form says its recipe came from a preview-only page. */
export function isIncompleteImport(value: FormDataEntryValue | null): boolean {
  return value === INCOMPLETE_PREVIEW;
}
