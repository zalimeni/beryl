import type { PrefFormState } from '../../../lib/preferences/state';

/** A message under one field. Shows nothing when there is no error. */
export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className="error" role="alert">
      {message}
    </p>
  );
}

/** The result of a whole form: a success note or an overall error. */
export function FormMessage({ state, id }: { state: PrefFormState; id: string }) {
  if (state.status === 'idle') return null;
  return (
    <p id={id} className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.message}
    </p>
  );
}

/** The error for one field, or undefined. */
export function fieldError(state: PrefFormState, field: string): string | undefined {
  return state.status === 'error' ? state.fieldErrors[field] : undefined;
}

/** What the person last typed for a field after a failed save, or the saved value. */
export function textValue(state: PrefFormState, field: string, saved: string): string {
  if (state.status === 'error') {
    const typed = state.values?.[field];
    if (typeof typed === 'string') return typed;
  }
  return saved;
}
