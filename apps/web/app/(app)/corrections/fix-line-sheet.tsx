'use client';

import { displayUnit } from '@beryl/core';
import { useEffect, useId, useRef, useState } from 'react';
import { Sheet } from '../../../components/ui/sheet';
import { UNIT_KEYS, NO_UNIT } from '../../../lib/corrections/fix-reading';
import {
  guessSplit,
  previewText,
  SHEET_LIMITS,
  type SheetFieldErrors,
  type SheetValues,
} from '../../../lib/corrections/line-sheet';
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
  save: (values: SheetValues, includeBuyAs: boolean) => Promise<SheetResult>;
  /** Replace the line with two lines. */
  split: (first: string, second: string) => Promise<SheetResult>;
  onSaved: (message: string, shareRecipeId?: string) => void;
  /**
   * The recipe whose "Source data" link shows at the bottom, or null for none.
   * Pass it only for a recipe that has a source.
   */
  sourceRecipeId?: string | null;
}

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
    setMessage(result.message);
    setErrors(result.fieldErrors);
  };

  const onSave = () => {
    setPending(true);
    setMessage(null);
    void save(values, showBuyAs && buyAsLoaded).then(finish);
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

      <div className="field">
        <label htmlFor={id('amount')}>Amount</label>
        <input
          {...fieldProps('amount')}
          type="text"
          inputMode="decimal"
          value={values.amount}
          onChange={(event) => set('amount', event.target.value)}
          autoComplete="off"
          aria-describedby={[`${id('amount')}-hint`, errors.amount ? `${id('amount')}-error` : null]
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
        <label htmlFor={id('ingredient')}>Ingredient</label>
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
            <li>
              <button
                type="button"
                className="pill pill-plain fix-pill"
                onClick={() => ingredientRef.current?.focus()}
              >
                Other…
              </button>
            </li>
          </ul>
        ) : null}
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
        />
        <datalist id={id('names')}>
          {suggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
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

      {message ? (
        <p role="alert" className="error">
          {message}
        </p>
      ) : null}

      <div className="action-row">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={onSave}>
          {pending ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={pending}
          onClick={() => setSplitting(guessSplit(original))}
        >
          Split into two lines
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
      {sourceRecipeId !== null ? <SourceDataLink recipeId={sourceRecipeId} /> : null}
    </div>
  );
}
