'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { idle, type FormState } from '../../../../lib/forms';
import {
  DEFAULT_FOOD_GROUP,
  DEFAULT_SHELF_LIFE,
  FOOD_GROUPS,
  FOOD_GROUP_LABELS,
  SHELF_LIFE_CLASSES,
  SHELF_LIFE_LABELS,
} from '../../../../lib/attention/ingredient-options';
import { INGREDIENT_NAME_MAX } from '../../../../lib/attention/form-input';
import type { FixFormValues } from '../../../../lib/corrections/fix-reading';
import { FixReadingForm } from '../../corrections/fix-reading-form';
import { createIngredientAction, keepLineAction, matchLineAction } from './actions';
import { useSuccessNotice } from './notice';

/**
 * An error stays next to its form, because the line stays in the list. A
 * success goes to the notice above the list, because the fixed line leaves it.
 */
function Message({ state }: { state: FormState }) {
  useSuccessNotice(state);
  if (state.status !== 'error') return null;
  return (
    <p className="error" role="alert">
      {state.message}
    </p>
  );
}

interface LineActionsProps {
  lineId: string;
  recipeId: string;
  /** The ingredient name the parser found, or null. */
  item: string | null;
  /** Id of the shared `<datalist>` of ingredient names. */
  listId: string;
  /** The stored values, to prefill "Fix reading". */
  fixValues: FixFormValues;
}

/**
 * The quiet actions for one flagged line. The forms that need input sit in
 * `<details>`, so they open without JavaScript.
 */
export function LineActions({ lineId, recipeId, item, listId, fixValues }: LineActionsProps) {
  const [keepState, keepAction, keepPending] = useActionState(keepLineAction, idle);

  return (
    <div className="line-actions">
      <div className="action-row">
        <form action={keepAction}>
          <input type="hidden" name="line" value={lineId} />
          <button type="submit" className="btn btn-secondary" disabled={keepPending}>
            Looks right
          </button>
        </form>
        <Link href={`/recipes/${recipeId}/edit`} className="btn btn-secondary">
          Edit line
        </Link>
      </div>
      <Message state={keepState} />
      <details>
        <summary>Fix reading</summary>
        <FixReadingForm lineId={lineId} initial={fixValues} listId={listId} />
      </details>
      <MatchForm lineId={lineId} item={item} listId={listId} />
      <NewIngredientForm lineId={lineId} item={item} />
    </div>
  );
}

function RememberChoice({
  checked,
  onChange,
  item,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  item: string | null;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        name="remember"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {item ? `Remember “${item}” for next time` : 'Remember this wording for next time'}
      </span>
    </label>
  );
}

interface FormProps {
  lineId: string;
  /** The ingredient name the parser found, or null. */
  item: string | null;
  /**
   * Always remember the wording, with no checkbox. For "New ingredients",
   * where remembering it is what matches every line with that wording.
   */
  rememberAlways?: boolean;
}

/** The "Remember" checkbox, or a hidden "on" when it is not a choice. */
function Remember({
  always,
  checked,
  onChange,
  item,
}: {
  always: boolean;
  checked: boolean;
  onChange: (next: boolean) => void;
  item: string | null;
}) {
  if (always) return <input type="hidden" name="remember" value="on" />;
  return <RememberChoice checked={checked} onChange={onChange} item={item} />;
}

export function MatchForm({
  lineId,
  item,
  listId,
  rememberAlways = false,
}: FormProps & { listId: string }) {
  const [state, action, pending] = useActionState(matchLineAction, idle);
  // Controlled, so a failed save keeps what the person typed.
  const [ingredient, setIngredient] = useState('');
  const [remember, setRemember] = useState(true);
  const fieldId = `match-${lineId}`;

  return (
    <details>
      <summary>Match to ingredient</summary>
      <form action={action} className="line-form">
        <input type="hidden" name="line" value={lineId} />
        <div className="field">
          <label htmlFor={fieldId}>Ingredient</label>
          <input
            id={fieldId}
            name="ingredient"
            list={listId}
            value={ingredient}
            onChange={(event) => setIngredient(event.target.value)}
            required
            maxLength={INGREDIENT_NAME_MAX}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
        <Remember always={rememberAlways} checked={remember} onChange={setRemember} item={item} />
        <button type="submit" className="btn btn-primary" disabled={pending}>
          Match
        </button>
        <Message state={state} />
      </form>
    </details>
  );
}

export function NewIngredientForm({ lineId, item, rememberAlways = false }: FormProps) {
  const [state, action, pending] = useActionState(createIngredientAction, idle);
  const [name, setName] = useState(item ?? '');
  const [foodGroup, setFoodGroup] = useState<string>(DEFAULT_FOOD_GROUP);
  const [shelfLife, setShelfLife] = useState<string>(DEFAULT_SHELF_LIFE);
  const [remember, setRemember] = useState(true);
  const nameId = `new-name-${lineId}`;
  const groupId = `new-group-${lineId}`;
  const shelfId = `new-shelf-${lineId}`;

  return (
    <details>
      <summary>New ingredient</summary>
      <form action={action} className="line-form">
        <input type="hidden" name="line" value={lineId} />
        <div className="field">
          <label htmlFor={nameId}>Name</label>
          <input
            id={nameId}
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={INGREDIENT_NAME_MAX}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={`${nameId}-hint`}
          />
          <p id={`${nameId}-hint`} className="hint">
            Lowercase and singular, such as “tomato”.
          </p>
        </div>
        <div className="field">
          <label htmlFor={groupId}>Food group</label>
          <select
            id={groupId}
            name="foodGroup"
            value={foodGroup}
            onChange={(event) => setFoodGroup(event.target.value)}
          >
            {FOOD_GROUPS.map((group) => (
              <option key={group} value={group}>
                {FOOD_GROUP_LABELS[group]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={shelfId}>How long it keeps</label>
          <select
            id={shelfId}
            name="shelfLife"
            value={shelfLife}
            onChange={(event) => setShelfLife(event.target.value)}
          >
            {SHELF_LIFE_CLASSES.map((choice) => (
              <option key={choice} value={choice}>
                {SHELF_LIFE_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <Remember always={rememberAlways} checked={remember} onChange={setRemember} item={item} />
        <button type="submit" className="btn btn-primary" disabled={pending}>
          Add and match
        </button>
        <Message state={state} />
      </form>
    </details>
  );
}
