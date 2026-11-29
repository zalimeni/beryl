'use client';

import { useActionState } from 'react';
import { idle, type FormState } from '../../../lib/forms';

type Action = (previous: FormState, formData: FormData) => Promise<FormState>;

/**
 * A one-tap button for one meal, such as "Cooked" or "Undo". It sends one
 * hidden id and shows the error next to the button. It works without
 * JavaScript.
 */
export function MealActionButton({
  action,
  name,
  value,
  label,
  title,
  primary = false,
  wide = false,
}: {
  action: Action;
  name: string;
  value: string;
  label: string;
  /** The meal's recipe title, read out after the label. */
  title: string;
  primary?: boolean;
  /** Fill the width of the card: the one main button of a meal. */
  wide?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  return (
    <form action={formAction} className={wide ? 'plan-main-action' : 'plan-remove'}>
      <input type="hidden" name={name} value={value} />
      <button
        type="submit"
        className={primary ? 'btn btn-primary' : 'btn btn-secondary'}
        disabled={pending}
      >
        {label}
        <span className="visually-hidden"> {title}</span>
      </button>
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
