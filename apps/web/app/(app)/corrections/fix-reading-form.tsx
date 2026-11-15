'use client';

import { useActionState } from 'react';
import {
  FIX_LIMITS,
  idleFixForm,
  NO_UNIT,
  UNIT_KEYS,
  type FixFieldName,
  type FixFormValues,
} from '../../../lib/corrections/fix-reading';
import { fixReadingAction } from './actions';
import './corrections.css';

interface FixReadingFormProps {
  lineId: string;
  /** The stored values, shown at first and after a save. */
  initial: FixFormValues;
  /** Id of the shared `<datalist>` of ingredient names. */
  listId: string;
}

/**
 * Correct one line field by field. A failed save keeps what the person
 * typed and shows a message by each bad field. It sits in a disclosure, so it
 * opens without JavaScript, and the button shows a pending state.
 */
export function FixReadingForm({ lineId, initial, listId }: FixReadingFormProps) {
  const [state, action, pending] = useActionState(fixReadingAction, idleFixForm);
  const values = state.status === 'error' ? state.values : initial;
  const errors = state.status === 'error' ? state.fieldErrors : {};
  const idFor = (name: FixFieldName) => `fix-${lineId}-${name}`;

  const fieldProps = (name: FixFieldName, hint = false) => {
    const describedBy = [
      hint ? `${idFor(name)}-hint` : null,
      errors[name] ? `${idFor(name)}-error` : null,
    ]
      .filter(Boolean)
      .join(' ');
    return {
      id: idFor(name),
      name,
      'aria-invalid': errors[name] ? true : undefined,
      'aria-describedby': describedBy === '' ? undefined : describedBy,
    } as const;
  };
  const fieldError = (name: FixFieldName) =>
    errors[name] ? (
      <p id={`${idFor(name)}-error`} className="error field-error">
        {errors[name]}
      </p>
    ) : null;

  // The key remounts the fields when the stored values change after a save,
  // so they show the new values. The message below is outside the form, so it stays.
  return (
    <div className="fix-form-wrap">
      <form
        action={action}
        className="fix-form"
        noValidate
        key={state.status === 'error' ? 'typed' : JSON.stringify(initial)}
      >
        <input type="hidden" name="line" value={lineId} />
        <div className="field-row">
          <div className="field">
            <label htmlFor={idFor('quantity')}>Amount</label>
            <input
              {...fieldProps('quantity', true)}
              type="text"
              inputMode="decimal"
              defaultValue={values.quantity}
              autoComplete="off"
            />
            <p id={`${idFor('quantity')}-hint`} className="hint">
              Such as 2, 1.5, or 1/2.
            </p>
            {fieldError('quantity')}
          </div>
          <div className="field">
            <label htmlFor={idFor('quantityMax')}>Upper amount</label>
            <input
              {...fieldProps('quantityMax', true)}
              type="text"
              inputMode="decimal"
              defaultValue={values.quantityMax}
              autoComplete="off"
            />
            <p id={`${idFor('quantityMax')}-hint`} className="hint">
              For a range such as 3-4. Leave empty otherwise.
            </p>
            {fieldError('quantityMax')}
          </div>
        </div>
        <div className="field">
          <label htmlFor={idFor('unit')}>Unit</label>
          <select {...fieldProps('unit')} defaultValue={values.unit}>
            <option value={NO_UNIT}>None</option>
            {UNIT_KEYS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
          {fieldError('unit')}
        </div>
        <div className="field">
          <label htmlFor={idFor('ingredient')}>Ingredient</label>
          <input
            {...fieldProps('ingredient', true)}
            type="text"
            list={listId}
            defaultValue={values.ingredient}
            maxLength={FIX_LIMITS.ingredient}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <p id={`${idFor('ingredient')}-hint`} className="hint">
            Type to search. Leave empty for no match.
          </p>
          {fieldError('ingredient')}
        </div>
        <div className="field">
          <label htmlFor={idFor('note')}>Note</label>
          <input
            {...fieldProps('note')}
            type="text"
            defaultValue={values.note}
            maxLength={FIX_LIMITS.note}
            autoComplete="off"
          />
          {fieldError('note')}
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : 'Save reading'}
        </button>
        {state.status === 'error' && state.message ? (
          <p role="alert" className="error">
            {state.message}
          </p>
        ) : null}
      </form>
      {state.status === 'success' ? (
        <p role="status" className="success">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
