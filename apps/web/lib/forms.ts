/** Result of a form's server action, shown next to the form. */
export type FormState =
  | { readonly status: 'idle' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'success';
      readonly message: string;
      /** Set when this action finished a recipe's last To fix item: offer to share the fixes. */
      readonly shareRecipeId?: string;
    };

export const idle: FormState = { status: 'idle' };

export function failure(message: string): FormState {
  return { status: 'error', message };
}

export function success(message: string): FormState {
  return { status: 'success', message };
}

/** A success that also offers to share the fixes of a recipe (#462). */
export function successWithShare(message: string, shareRecipeId: string | undefined): FormState {
  return shareRecipeId ? { status: 'success', message, shareRecipeId } : success(message);
}
