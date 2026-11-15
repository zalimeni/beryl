'use client';

import { useActionState } from 'react';
import { idleState } from '../../../lib/preferences/state';
import { WEEKDAYS } from '../../../lib/preferences/weekdays';
import { OPTION_COUNT_MAX, OPTION_COUNT_MIN } from '../../../lib/preferences/validate';
import { FieldError, FormMessage, fieldError, textValue } from '../form-parts';
import { saveHousehold } from './actions';

/** The saved settings, as strings for the form. An empty string means not set. */
export interface HouseholdFormValues {
  adults: string;
  children: string;
  minServings: string;
  activeMinutesLimit: string;
  cookingDays: readonly number[];
  planningDay: string;
  optionCount: string;
  recencyWindowDays: string;
}

const OPTION_COUNTS = Array.from(
  { length: OPTION_COUNT_MAX - OPTION_COUNT_MIN + 1 },
  (_, index) => OPTION_COUNT_MIN + index,
);

export function HouseholdForm({ saved }: { saved: HouseholdFormValues }) {
  const [state, action, pending] = useActionState(saveHousehold, idleState);

  // After a failed save, show what the person typed. Otherwise show what is saved.
  const checkedDays: readonly string[] =
    state.status === 'error' && Array.isArray(state.values?.cookingDays)
      ? state.values.cookingDays
      : saved.cookingDays.map(String);

  const number = (name: string, label: string, help: string, required = false) => {
    const savedValue = saved[name as keyof HouseholdFormValues] as string;
    const error = fieldError(state, name);
    return (
      <div className="field">
        <label htmlFor={`household-${name}`}>{label}</label>
        <input
          id={`household-${name}`}
          name={name}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          required={required}
          defaultValue={textValue(state, name, savedValue)}
          aria-invalid={error ? true : undefined}
          aria-describedby={`household-${name}-help${error ? ` household-${name}-error` : ''}`}
        />
        <p id={`household-${name}-help`} className="hint">
          {help}
        </p>
        <FieldError id={`household-${name}-error`} message={error} />
      </div>
    );
  };

  const planningError = fieldError(state, 'planningDay');
  const optionError = fieldError(state, 'optionCount');
  const daysError = fieldError(state, 'cookingDays');

  return (
    <form action={action} className="stack" noValidate>
      {number('adults', 'Adults', 'Leave empty if not set.')}
      {number('children', 'Children', 'Leave empty if not set.')}
      {number(
        'minServings',
        'Minimum servings',
        'The fewest servings a recipe should make. Leave empty for no minimum.',
      )}
      {number(
        'activeMinutesLimit',
        'Active time limit (minutes)',
        'The most hands-on time a suggested recipe may need. Leave empty for no limit.',
      )}

      <fieldset
        className="field"
        aria-describedby={`household-cookingDays-help${daysError ? ' household-cookingDays-error' : ''}`}
      >
        <legend>Cooking days</legend>
        <div className="choices">
          {WEEKDAYS.map((day) => (
            <label key={day.value} className="choice">
              <input
                type="checkbox"
                name="cookingDays"
                value={day.value}
                defaultChecked={checkedDays.includes(String(day.value))}
              />
              {day.label}
            </label>
          ))}
        </div>
        <p id="household-cookingDays-help" className="hint">
          The days you cook. Choose none if it varies.
        </p>
        <FieldError id="household-cookingDays-error" message={daysError} />
      </fieldset>

      <div className="field">
        <label htmlFor="household-planningDay">Planning day</label>
        <select
          id="household-planningDay"
          name="planningDay"
          defaultValue={textValue(state, 'planningDay', saved.planningDay)}
          aria-invalid={planningError ? true : undefined}
          aria-describedby={`household-planningDay-help${planningError ? ' household-planningDay-error' : ''}`}
        >
          <option value="">Not set</option>
          {WEEKDAYS.map((day) => (
            <option key={day.value} value={day.value}>
              {day.label}
            </option>
          ))}
        </select>
        <p id="household-planningDay-help" className="hint">
          The day you plan the week. A week for notes ends the day before it, or on Sunday if this
          is not set.
        </p>
        <FieldError id="household-planningDay-error" message={planningError} />
      </div>

      <div className="field">
        <label htmlFor="household-optionCount">Options to show</label>
        <select
          id="household-optionCount"
          name="optionCount"
          defaultValue={textValue(state, 'optionCount', saved.optionCount)}
          aria-invalid={optionError ? true : undefined}
          aria-describedby={`household-optionCount-help${optionError ? ' household-optionCount-error' : ''}`}
        >
          {OPTION_COUNTS.map((count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </select>
        <p id="household-optionCount-help" className="hint">
          How many choices any list of options shows.
        </p>
        <FieldError id="household-optionCount-error" message={optionError} />
      </div>

      {number(
        'recencyWindowDays',
        'Recency window (days)',
        'Recipes cooked within this many days rank lower.',
        true,
      )}

      <FormMessage state={state} id="household-message" />
      <button type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}
