'use client';

import { useActionState, useState } from 'react';
import { NOTE_EXPIRY_LABELS, RULE_TYPE_LABELS } from '../../../lib/preferences/labels';
import { idleState } from '../../../lib/preferences/state';
import { RULE_TYPES } from '../../../lib/preferences/validate';
import { formatDate } from '../../../lib/preferences/dates';
import type { PreferenceRuleType } from '../../../lib/supabase/types/preferences';
import { FieldError, FormMessage, fieldError, textValue } from '../form-parts';
import {
  addNote,
  addPreference,
  deleteNote,
  deletePreference,
  togglePreference,
  updatePreference,
} from './actions';

/** The id of the datalist the page renders once, listing every ingredient name. */
export const INGREDIENT_LIST_ID = 'ingredient-options';

export interface PreferenceItem {
  id: string;
  ruleText: string;
  /** Name of the linked ingredient, or an empty string. */
  ingredientName: string;
  ruleType: PreferenceRuleType | null;
  active: boolean;
}

/** Add a preference, or edit one when `preference` is given. */
export function PreferenceForm({ preference }: { preference?: PreferenceItem }) {
  const [state, action, pending] = useActionState(
    preference ? updatePreference : addPreference,
    idleState,
  );
  const prefix = preference ? `preference-${preference.id}` : 'preference-new';

  // The rule type needs an ingredient. The server checks this too; the
  // disabled select only saves a wasted round trip.
  const savedIngredient = preference?.ingredientName ?? '';
  const [ingredient, setIngredient] = useState(savedIngredient);
  const hasIngredient = ingredient.trim() !== '';

  const textError = fieldError(state, 'ruleText');
  const ingredientError = fieldError(state, 'ingredient');
  const typeError = fieldError(state, 'ruleType');

  return (
    <form
      action={action}
      className="stack"
      noValidate
      onReset={() => setIngredient(textValue(state, 'ingredient', savedIngredient))}
    >
      {preference ? <input type="hidden" name="id" value={preference.id} /> : null}

      <div className="field">
        <label htmlFor={`${prefix}-text`}>Preference</label>
        <textarea
          id={`${prefix}-text`}
          name="ruleText"
          maxLength={500}
          required
          defaultValue={textValue(state, 'ruleText', preference?.ruleText ?? '')}
          aria-invalid={textError ? true : undefined}
          aria-describedby={textError ? `${prefix}-text-error` : undefined}
        />
        <FieldError id={`${prefix}-text-error`} message={textError} />
      </div>

      <div className="field">
        <label htmlFor={`${prefix}-ingredient`}>Ingredient (optional)</label>
        <input
          id={`${prefix}-ingredient`}
          name="ingredient"
          type="text"
          list={INGREDIENT_LIST_ID}
          autoComplete="off"
          defaultValue={textValue(state, 'ingredient', savedIngredient)}
          onChange={(event) => setIngredient(event.currentTarget.value)}
          aria-invalid={ingredientError ? true : undefined}
          aria-describedby={`${prefix}-ingredient-help${ingredientError ? ` ${prefix}-ingredient-error` : ''}`}
        />
        <p id={`${prefix}-ingredient-help`} className="hint">
          Start typing to search the ingredient list.
        </p>
        <FieldError id={`${prefix}-ingredient-error`} message={ingredientError} />
      </div>

      <div className="field">
        <label htmlFor={`${prefix}-type`}>Rule type (optional)</label>
        <select
          id={`${prefix}-type`}
          name="ruleType"
          disabled={!hasIngredient}
          defaultValue={textValue(state, 'ruleType', preference?.ruleType ?? '')}
          aria-invalid={typeError ? true : undefined}
          aria-describedby={`${prefix}-type-help${typeError ? ` ${prefix}-type-error` : ''}`}
        >
          <option value="">None</option>
          {RULE_TYPES.map((type) => (
            <option key={type} value={type}>
              {RULE_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
        <p id={`${prefix}-type-help`} className="hint">
          Choose an ingredient first to turn this on.
        </p>
        <FieldError id={`${prefix}-type-error`} message={typeError} />
      </div>

      <FormMessage state={state} id={`${prefix}-message`} />
      <button type="submit" disabled={pending}>
        {pending ? 'Saving…' : preference ? 'Save changes' : 'Add preference'}
      </button>
    </form>
  );
}

/** One standing preference, with its actions. */
export function PreferenceRow({ preference }: { preference: PreferenceItem }) {
  const [toggleState, toggleAction, togglePending] = useActionState(togglePreference, idleState);
  const [deleteState, deleteAction, deletePending] = useActionState(deletePreference, idleState);
  const prefix = `preference-${preference.id}`;

  return (
    <li className="settings-item">
      <p className={preference.active ? undefined : 'muted'}>{preference.ruleText}</p>
      <p className="hint">
        {preference.active ? null : <span className="badge">Off</span>}{' '}
        {preference.ingredientName ? `Ingredient: ${preference.ingredientName}. ` : ''}
        {preference.ruleType ? `Rule type: ${RULE_TYPE_LABELS[preference.ruleType]}.` : ''}
      </p>
      <div className="item-actions">
        <form action={toggleAction}>
          <input type="hidden" name="id" value={preference.id} />
          <input type="hidden" name="active" value={String(!preference.active)} />
          <button type="submit" disabled={togglePending}>
            {preference.active ? 'Turn off' : 'Turn on'}
          </button>
        </form>
        <form
          action={deleteAction}
          onSubmit={(event) => {
            if (!window.confirm('Delete this preference?')) event.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={preference.id} />
          <button type="submit" className="danger" disabled={deletePending}>
            Delete
          </button>
        </form>
      </div>
      <FormMessage state={toggleState} id={`${prefix}-toggle-message`} />
      <FormMessage state={deleteState} id={`${prefix}-delete-message`} />
      <details>
        <summary>Edit</summary>
        <PreferenceForm preference={preference} />
      </details>
    </li>
  );
}

const localDate = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** Add a temporary note for this week or next week. */
export function NoteForm() {
  const [state, action, pending] = useActionState(addNote, idleState);
  const textError = fieldError(state, 'noteText');
  const expiryError = fieldError(state, 'expiry');
  const chosen = textValue(state, 'expiry', 'this_week');

  return (
    <form
      // Send the browser's local date, because the server does not know the time zone.
      action={(formData) => {
        formData.set('today', localDate());
        return action(formData);
      }}
      className="stack"
      noValidate
    >
      <div className="field">
        <label htmlFor="note-text">Note</label>
        <textarea
          id="note-text"
          name="noteText"
          maxLength={500}
          required
          defaultValue={textValue(state, 'noteText', '')}
          aria-invalid={textError ? true : undefined}
          aria-describedby={textError ? 'note-text-error' : undefined}
        />
        <FieldError id="note-text-error" message={textError} />
      </div>

      <fieldset className="field" aria-describedby={expiryError ? 'note-expiry-error' : undefined}>
        <legend>How long</legend>
        <div className="choices">
          {(Object.keys(NOTE_EXPIRY_LABELS) as (keyof typeof NOTE_EXPIRY_LABELS)[]).map(
            (choice) => (
              <label key={choice} className="choice">
                <input
                  type="radio"
                  name="expiry"
                  value={choice}
                  defaultChecked={chosen === choice}
                />
                {NOTE_EXPIRY_LABELS[choice]}
              </label>
            ),
          )}
        </div>
        <FieldError id="note-expiry-error" message={expiryError} />
      </fieldset>

      <FormMessage state={state} id="note-message" />
      <button type="submit" disabled={pending}>
        {pending ? 'Adding…' : 'Add note'}
      </button>
    </form>
  );
}

export interface NoteItem {
  id: string;
  noteText: string;
  expiresOn: string;
}

/** One active note, with its expiry date and a delete button. */
export function NoteRow({ note }: { note: NoteItem }) {
  const [state, action, pending] = useActionState(deleteNote, idleState);
  return (
    <li className="settings-item">
      <p>{note.noteText}</p>
      <p className="hint">
        Until <time dateTime={note.expiresOn}>{formatDate(note.expiresOn)}</time>
      </p>
      <form
        action={action}
        onSubmit={(event) => {
          if (!window.confirm('Delete this note?')) event.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={note.id} />
        <button type="submit" className="danger" disabled={pending}>
          Delete
        </button>
      </form>
      <FormMessage state={state} id={`note-${note.id}-message`} />
    </li>
  );
}
