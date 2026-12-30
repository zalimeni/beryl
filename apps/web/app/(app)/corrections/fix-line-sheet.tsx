'use client';

import { displayUnit } from '@beryl/core';
import { useEffect, useId, useRef, useState } from 'react';
import { Sheet } from '../../../components/ui/sheet';
import { UNIT_KEYS, NO_UNIT } from '../../../lib/corrections/fix-reading';
import {
  guessSplit,
  previewText,
  SHEET_LIMITS,
  type KindChange,
  type LineKind,
  type NewIngredientChoice,
  type SheetFieldErrors,
  type SheetValues,
} from '../../../lib/corrections/line-sheet';
import {
  DEFAULT_FOOD_GROUP,
  DEFAULT_SHELF_LIFE,
  FOOD_GROUPS,
  FOOD_GROUP_LABELS,
  SHELF_LIFE_CLASSES,
  SHELF_LIFE_LABELS,
} from '../../../lib/attention/ingredient-options';
import { BUY_AS_CHOICES } from '../../../lib/recipes/buy-as-overrides';
import type { FixFocus } from '../../../lib/nav/redirects';
import { SourceDataLink } from '../recipes/source-data';
import { searchIngredientsAction, sheetHintsAction, type SheetResult } from './sheet-actions';
import './fix-line-sheet.css';

export interface FixLineSheetProps {
  open: boolean;
  onClose: () => void;
  /** The text the line has now. "From the recipe" shows it until the original loads. */
  originalText: string;
  /** The stored line, or null for a line of the editor that is not saved yet. */
  lineId: string | null;
  initial: SheetValues;
  /** Show "How you buy it". Only for a stored line. */
  showBuyAs: boolean;
  /** The field to focus when the sheet opens. */
  focus?: FixFocus | null;
  /**
   * Save the fields. The sheet closes and calls `onSaved` when this succeeds.
   * `includeBuyAs` is false until the line's current kind has loaded, so a
   * save never clears a kind the sheet has not shown.
   */
  save: (
    values: SheetValues,
    includeBuyAs: boolean,
    newIngredient?: NewIngredientChoice,
  ) => Promise<SheetResult>;
  /**
   * Say the line is a section heading or not an ingredient. Only for a stored
   * line: with it, the sheet offers "This line is". Without it (the editor), the
   * sheet is for ingredients only.
   */
  setKind?: (kind: KindChange) => Promise<SheetResult>;
  /** Replace the line with two lines. */
  split: (first: string, second: string) => Promise<SheetResult>;
  onSaved: (message: string, shareRecipeId?: string) => void;
  /**
   * The recipe whose "Source data" link shows at the bottom, or null for none.
   * Pass it only for a recipe that has a source.
   */
  sourceRecipeId?: string | null;
}

const KIND_CHOICES: readonly { value: LineKind; label: string }[] = [
  { value: 'ingredient', label: 'Ingredient' },
  { value: 'heading', label: 'Section heading' },
  { value: 'text', label: 'Not an ingredient' },
];

const KIND_HELP: Record<Exclude<LineKind, 'ingredient'>, string> = {
  heading: 'It becomes a heading for the lines after it, and is not an ingredient.',
  text: 'It stays on the recipe as plain text, and is left out of groceries and To fix. You can turn it back into an ingredient on the recipe.',
};

/** The label of a unit in the list: "can (tin)" where the display word differs. */
function unitLabel(key: string): string {
  const shown = displayUnit(key, 1);
  return shown === key ? key : `${key} (${shown})`;
}

/**
 * Fix one ingredient line. The original text is read only, on top. Below it,
 * the fields, and "Will read as", the line rebuilt from the fields. Saving
 * rewrites the line from the fields. "Split into two lines" turns it into two.
 */
export function FixLineSheet(props: FixLineSheetProps) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title="Fix line">
      <SheetForm {...props} />
    </Sheet>
  );
}

function SheetForm({
  onClose,
  originalText,
  lineId,
  initial,
  showBuyAs,
  focus = null,
  save,
  setKind,
  split,
  onSaved,
  sourceRecipeId = null,
}: FixLineSheetProps) {
  const ids = useId();
  const id = (name: string) => `${ids}-${name}`;
  const [values, setValues] = useState<SheetValues>(initial);
  const [original, setOriginal] = useState(originalText);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [errors, setErrors] = useState<SheetFieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [buyAsLoaded, setBuyAsLoaded] = useState(false);
  const [splitting, setSplitting] = useState<[string, string] | null>(null);
  const [lineKind, setLineKind] = useState<LineKind>('ingredient');
  // A name that is not in the catalog, and the choices for adding it.
  const [adding, setAdding] = useState<{ name: string; choice: NewIngredientChoice } | null>(null);
  const ingredientRef = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The original and the pills come from the server once the sheet is open.
  useEffect(() => {
    let current = true;
    void sheetHintsAction({ line: lineId, text: originalText, current: initial.ingredient }).then(
      (hints) => {
        if (!current || hints === null) return;
        setOriginal(hints.original);
        setCandidates(hints.candidates);
        if (lineId !== null) {
          setValues((previous) => ({ ...previous, buyAs: hints.buyAs ?? '' }));
          setBuyAsLoaded(true);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [lineId, originalText, initial.ingredient]);

  useEffect(() => {
    if (focus === 'ingredient') ingredientRef.current?.focus();
  }, [focus]);

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  const set = (name: keyof SheetValues, value: string) => {
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  };

  const onIngredientInput = (value: string) => {
    set('ingredient', value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      void searchIngredientsAction(value).then(setSuggestions);
    }, 200);
  };

  const finish = (result: SheetResult) => {
    setPending(false);
    if (result.status === 'success') {
      onSaved(result.message, result.shareRecipeId);
      onClose();
      return;
    }
    if (result.newIngredient !== undefined) {
      setAdding({
        name: result.newIngredient,
        choice: { foodGroup: DEFAULT_FOOD_GROUP, shelfLife: DEFAULT_SHELF_LIFE, buyAs: '' },
      });
      setMessage(null);
      return;
    }
    setMessage(result.message);
    setErrors(result.fieldErrors);
  };

  const onSave = () => {
    setPending(true);
    setMessage(null);
    if (lineKind !== 'ingredient' && setKind) {
      void setKind(lineKind).then(finish);
      return;
    }
    void save(values, showBuyAs && buyAsLoaded).then(finish);
  };

  const onAddAndSave = () => {
    if (adding === null) return;
    setPending(true);
    setMessage(null);
    void save(values, showBuyAs && buyAsLoaded, adding.choice).then((result) => {
      if (result.status === 'error') setAdding(null);
      finish(result);
    });
  };

  const onSplit = () => {
    if (splitting === null) return;
    setPending(true);
    setMessage(null);
    void split(splitting[0], splitting[1]).then(finish);
  };

  const preview = previewText(values);
  const fieldProps = (name: keyof SheetValues) => ({
    id: id(name),
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${id(name)}-error` : undefined,
  });
  const fieldError = (name: keyof SheetValues) =>
    errors[name] ? (
      <p id={`${id(name)}-error`} className="error field-error">
        {errors[name]}
      </p>
    ) : null;

  if (adding !== null) {
    const setChoice = (name: keyof NewIngredientChoice, value: string) =>
      setAdding({ name: adding.name, choice: { ...adding.choice, [name]: value } });
    return (
      <div className="fix-sheet">
        <p className="fix-add-title">
          <strong>Add “{adding.name}” to your ingredients?</strong>
        </p>
        <p className="hint">
          It is saved on this line too. You can change it later in Ingredients.
        </p>
        <div className="field">
          <label htmlFor={id('add-group')}>Food group</label>
          <select
            id={id('add-group')}
            value={adding.choice.foodGroup}
            onChange={(event) => setChoice('foodGroup', event.target.value)}
          >
            {FOOD_GROUPS.map((group) => (
              <option key={group} value={group}>
                {FOOD_GROUP_LABELS[group]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id('add-shelf')}>How long it keeps</label>
          <select
            id={id('add-shelf')}
            value={adding.choice.shelfLife}
            onChange={(event) => setChoice('shelfLife', event.target.value)}
          >
            {SHELF_LIFE_CLASSES.map((choice) => (
              <option key={choice} value={choice}>
                {SHELF_LIFE_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id('add-buy')}>How you buy it</label>
          <select
            id={id('add-buy')}
            value={adding.choice.buyAs}
            onChange={(event) => setChoice('buyAs', event.target.value)}
          >
            <option value="">Not sure yet</option>
            {BUY_AS_CHOICES.filter((choice) => choice.value !== '').map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
        {message ? (
          <p role="alert" className="error">
            {message}
          </p>
        ) : null}
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending}
            onClick={onAddAndSave}
          >
            {pending ? 'Saving…' : 'Add and save'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setAdding(null)}>
            Back
          </button>
        </div>
      </div>
    );
  }

  if (splitting !== null) {
    return (
      <div className="fix-sheet">
        <p className="hint">
          Write each item as its own line. Each one is read again when you save.
        </p>
        {[0, 1].map((index) => (
          <div className="field" key={index}>
            <label htmlFor={id(`part-${index}`)}>
              {index === 0 ? 'First line' : 'Second line'}
            </label>
            <input
              id={id(`part-${index}`)}
              type="text"
              value={splitting[index]}
              maxLength={300}
              autoComplete="off"
              onChange={(event) => {
                const next: [string, string] = [...splitting];
                next[index] = event.target.value;
                setSplitting(next);
              }}
            />
          </div>
        ))}
        {message ? (
          <p role="alert" className="error">
            {message}
          </p>
        ) : null}
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending || splitting[0].trim() === '' || splitting[1].trim() === ''}
            onClick={onSplit}
          >
            {pending ? 'Saving…' : 'Save two lines'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setSplitting(null)}>
            Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fix-sheet">
      <section aria-labelledby={id('original-label')} className="fix-original">
        <p id={id('original-label')} className="fix-label">
          From the recipe
        </p>
        {/* Text only: the line is untrusted data. */}
        <p className="fix-original-text">{original}</p>
      </section>

      {setKind ? (
        <fieldset className="fix-kind">
          <legend className="fix-label">This line is</legend>
          {KIND_CHOICES.map((choice) => (
            <label key={choice.value} className="fix-kind-choice">
              <input
                type="radio"
                name={id('kind')}
                value={choice.value}
                checked={lineKind === choice.value}
                onChange={() => {
                  setLineKind(choice.value);
                  setMessage(null);
                }}
              />
              <span>{choice.label}</span>
            </label>
          ))}
        </fieldset>
      ) : null}

      {lineKind === 'ingredient' ? (
        <>
          <div className="field">
            <label htmlFor={id('amount')}>Amount</label>
            <input
              {...fieldProps('amount')}
              type="text"
              inputMode="decimal"
              value={values.amount}
              onChange={(event) => set('amount', event.target.value)}
              autoComplete="off"
              aria-describedby={[
                `${id('amount')}-hint`,
                errors.amount ? `${id('amount')}-error` : null,
              ]
                .filter(Boolean)
                .join(' ')}
            />
            <p id={`${id('amount')}-hint`} className="hint">
              Such as 2, 1 1/2, or 3-4 for a range.
            </p>
            {fieldError('amount')}
          </div>

          <div className="field">
            <label htmlFor={id('unit')}>Unit</label>
            <select
              {...fieldProps('unit')}
              value={values.unit}
              onChange={(event) => set('unit', event.target.value)}
            >
              <option value={NO_UNIT}>No unit</option>
              {UNIT_KEYS.map((unit) => (
                <option key={unit} value={unit}>
                  {unitLabel(unit)}
                </option>
              ))}
            </select>
            {fieldError('unit')}
          </div>

          <div className="field">
            <label htmlFor={id('ingredient')}>Ingredient name</label>
            {candidates.length > 0 ? (
              <ul className="pill-row fix-pills" role="list" aria-label="Likely ingredients">
                {candidates.map((name) => (
                  <li key={name}>
                    <button
                      type="button"
                      className="pill pill-plain fix-pill"
                      aria-pressed={values.ingredient === name}
                      onClick={() => set('ingredient', name)}
                    >
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <>
              <input
                {...fieldProps('ingredient')}
                ref={ingredientRef}
                type="text"
                list={id('names')}
                value={values.ingredient}
                maxLength={SHEET_LIMITS.ingredient}
                onChange={(event) => onIngredientInput(event.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby={[
                  `${id('ingredient')}-hint`,
                  errors.ingredient ? `${id('ingredient')}-error` : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
              <datalist id={id('names')}>
                {suggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <p id={`${id('ingredient')}-hint`} className="hint">
                {candidates.length > 0 ? 'Pick a match above, or type a name.' : 'Type a name.'} A
                new name is added to your ingredients.
              </p>
            </>
            {fieldError('ingredient')}
          </div>

          <div className="field">
            <label htmlFor={id('note')}>Note</label>
            <input
              {...fieldProps('note')}
              type="text"
              value={values.note}
              maxLength={SHEET_LIMITS.note}
              onChange={(event) => set('note', event.target.value)}
              autoComplete="off"
            />
            <p className="hint">Preparation and size, such as drained or finely chopped.</p>
            {fieldError('note')}
          </div>

          {showBuyAs ? (
            <div className="field">
              <label htmlFor={id('buyAs')}>How you buy it</label>
              <select
                {...fieldProps('buyAs')}
                disabled={!buyAsLoaded}
                value={values.buyAs}
                onChange={(event) => set('buyAs', event.target.value)}
              >
                {BUY_AS_CHOICES.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>
              {fieldError('buyAs')}
            </div>
          ) : null}

          <p className="fix-preview" aria-live="polite">
            <span className="fix-label">Will read as</span>
            <strong>{preview ?? 'Check the fields above.'}</strong>
          </p>
        </>
      ) : (
        <p className="hint">{KIND_HELP[lineKind]}</p>
      )}

      {message ? (
        <p role="alert" className="error">
          {message}
        </p>
      ) : null}

      <div className="action-row">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={onSave}>
          {pending ? 'Saving…' : 'Save'}
        </button>
        {lineKind === 'ingredient' ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={pending}
            onClick={() => setSplitting(guessSplit(original))}
          >
            Split into two lines
          </button>
        ) : null}
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
      {sourceRecipeId !== null ? <SourceDataLink recipeId={sourceRecipeId} /> : null}
    </div>
  );
}
