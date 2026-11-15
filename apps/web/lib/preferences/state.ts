// The result of a settings or preferences form, shown next to the form.
// Unlike FormState in lib/forms.ts it can carry a message per field, and the
// submitted values so a failed form keeps what the person typed.

export type FieldErrors = Readonly<Record<string, string>>;

/** What the person typed, by field name. Plain text only. */
export type SubmittedValues = Readonly<Record<string, string | readonly string[]>>;

export type PrefFormState =
  | { readonly status: 'idle' }
  | { readonly status: 'success'; readonly message: string }
  | {
      readonly status: 'error';
      readonly message: string;
      readonly fieldErrors: FieldErrors;
      readonly values?: SubmittedValues;
    };

export const idleState: PrefFormState = { status: 'idle' };

export function successState(message: string): PrefFormState {
  return { status: 'success', message };
}

export function errorState(
  message: string,
  fieldErrors: FieldErrors = {},
  values?: SubmittedValues,
): PrefFormState {
  return { status: 'error', message, fieldErrors, values };
}
