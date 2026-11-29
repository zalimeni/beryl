'use client';

import { useActionState, useRef, useState, useSyncExternalStore } from 'react';
import { STOCK_MODE_LABELS, STOCK_MODES } from '@beryl/core';
import { idleState } from '../../../../lib/preferences/state';
import { WEEKDAYS } from '../../../../lib/preferences/weekdays';
import { OPTION_COUNT_MAX, OPTION_COUNT_MIN } from '../../../../lib/preferences/validate';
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
  /** IANA time zone name. An empty string means UTC. */
  timezone: string;
  /** True when the app filled the time zone in from a browser, and nobody has changed it. */
  timezoneFromBrowser: boolean;
  optionCount: string;
  recencyWindowDays: string;
  stockCheckDays: string;
  askLeftovers: boolean;
  stockMode: string;
}

/** Id of the `<datalist>` of time zone names. The page renders it. */
export const TIME_ZONE_LIST_ID = 'time-zone-options';

const subscribeNever = () => () => {};

/** The browser's own time zone name, or an empty string if it does not say. */
function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
}

/**
 * The time zone field. It is a plain text input with a list of names, so the
 * form works without JavaScript. With JavaScript, a button fills in the
 * device's time zone.
 */
function TimeZoneField({
  defaultValue,
  fromBrowser,
  error,
}: {
  defaultValue: string;
  fromBrowser: boolean;
  error?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [filled, setFilled] = useState('');
  // False on the server and during hydration, true afterwards. The button is
  // hidden until then, because it does nothing without JavaScript.
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );

  const fillFromDevice = () => {
    const zone = deviceTimeZone();
    if (zone === '' || inputRef.current === null) return;
    inputRef.current.value = zone;
    setFilled(zone);
  };

  const describedBy = [
    'household-timezone-help',
    filled ? 'household-timezone-filled' : null,
    error ? 'household-timezone-error' : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="field">
      <label htmlFor="household-timezone">Time zone</label>
      <input
        ref={inputRef}
        id="household-timezone"
        name="timezone"
        type="text"
        list={TIME_ZONE_LIST_ID}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {hydrated ? (
        <p>
          <button type="button" className="btn btn-secondary" onClick={fillFromDevice}>
            Use this device&apos;s time zone
          </button>
        </p>
      ) : null}
      <p id="household-timezone-help" className="hint">
        Decides what &ldquo;today&rdquo; means, for example when a note expires. Start typing a city
        or region to see names. Leave empty to use UTC.
        {fromBrowser ? ' We filled this in from a browser. Change it here if it is wrong.' : ''}
      </p>
      {filled ? (
        <p id="household-timezone-filled" className="hint" role="status">
          Filled in {filled}. Save to keep it.
        </p>
      ) : null}
      <FieldError id="household-timezone-error" message={error} />
    </div>
  );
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
  const timezoneError = fieldError(state, 'timezone');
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
            <label key={day.value} className="check">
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

      <TimeZoneField
        defaultValue={textValue(state, 'timezone', saved.timezone)}
        fromBrowser={saved.timezoneFromBrowser}
        error={timezoneError}
      />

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

      {number(
        'stockCheckDays',
        'Ask about stock every (days)',
        'How long the grocery review keeps a "Have it" or "Need it" answer before it asks again. From 1 to 90.',
        true,
      )}

      <div className="field">
        <label htmlFor="household-stockMode">Stock question</label>
        <select
          id="household-stockMode"
          name="stockMode"
          aria-describedby="household-stockMode-help"
          defaultValue={textValue(state, 'stockMode', saved.stockMode)}
        >
          {STOCK_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {STOCK_MODE_LABELS[mode]}
            </option>
          ))}
        </select>
        <p id="household-stockMode-help" className="hint">
          Smart asks about stock when it is due and uses an estimate from what you cook. Always ask
          asks in every review. Never ask leaves stock to you in the review: no question, no
          estimate, and nothing ticked for you.
        </p>
        <FieldError id="household-stockMode-error" message={fieldError(state, 'stockMode')} />
      </div>

      <div className="field">
        <label className="check">
          <input
            type="checkbox"
            name="askLeftovers"
            aria-describedby="household-askLeftovers-help"
            defaultChecked={
              state.status === 'error' ? state.values?.askLeftovers === 'on' : saved.askLeftovers
            }
          />
          Ask about leftovers after Cooked
        </label>
        <p id="household-askLeftovers-help" className="hint">
          After you mark a weeknight meal cooked, ask whether to plan or freeze the leftovers. With
          adults and children set, it only asks when the recipe makes more servings than people.
        </p>
      </div>

      <FormMessage state={state} id="household-message" />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}
