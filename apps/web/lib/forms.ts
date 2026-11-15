/** Result of a form's server action, shown next to the form. */
export type FormState =
  | { readonly status: 'idle' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'success'; readonly message: string };

export const idle: FormState = { status: 'idle' };

export function failure(message: string): FormState {
  return { status: 'error', message };
}

export function success(message: string): FormState {
  return { status: 'success', message };
}
