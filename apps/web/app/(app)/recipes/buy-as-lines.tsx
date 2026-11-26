'use client';

import { parseIngredientBlock } from '@beryl/core';
import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  BUY_AS_CHOICES,
  BUY_AS_SHORT,
  isBuyAsKind,
  lineKey,
  occurrences,
  overridesForLines,
  parseOverrides,
  serializeOverrides,
  type LineOverride,
} from '../../../lib/recipes/buy-as-overrides';

interface BuyAsLinesProps {
  /** The id of the ingredients textarea this control follows. */
  textareaId: string;
  /** The ingredients text the form starts with, for the first render. */
  initialText: string;
  /** The form's `buyAs` value to start from. */
  initialValue: string;
  error?: string;
}

/** The text of the ingredients textarea, read again on every input. */
export function useTextareaText(id: string, initialText: string): string {
  return useSyncExternalStore(
    (onChange) => {
      const el = document.getElementById(id);
      el?.addEventListener('input', onChange);
      return () => el?.removeEventListener('input', onChange);
    },
    () => {
      const el = document.getElementById(id);
      return el instanceof HTMLTextAreaElement ? el.value : initialText;
    },
    () => initialText,
  );
}

/**
 * The optional "How you buy it" control for each ingredient line (#304).
 * Collapsed. It never opens by itself and never asks. A line with a kind is
 * named under the summary, so it shows while the control is closed. The
 * kinds are posted in the hidden `buyAs` field, as `parseOverrides` reads.
 */
export function BuyAsLines({ textareaId, initialText, initialValue, error }: BuyAsLinesProps) {
  const text = useTextareaText(textareaId, initialText);
  // Every override the person has set, kept even while its line is edited
  // away, so typing a line again brings its kind back.
  const [all, setAll] = useState<readonly LineOverride[]>(() => parseOverrides(initialValue) ?? []);
  const texts = useMemo(() => parseIngredientBlock(text).map((l) => l.originalText), [text]);
  const places = useMemo(() => occurrences(texts), [texts]);
  const current = useMemo(() => overridesForLines(texts, all), [texts, all]);
  const kindAt = new Map(current.map((o) => [lineKey(o.text, o.occurrence), o.kind]));

  const choose = (lineText: string, occurrence: number, value: string) => {
    const rest = all.filter((o) => !(o.text === lineText && o.occurrence === occurrence));
    setAll(isBuyAsKind(value) ? [...rest, { text: lineText, occurrence, kind: value }] : rest);
  };

  return (
    <div className="field buy-as">
      <input type="hidden" name="buyAs" value={serializeOverrides(current)} />
      {current.length > 0 ? (
        <ul className="hint buy-as-set" role="list" aria-label="Lines with their own buying kind">
          {current.map((o) => (
            <li key={lineKey(o.text, o.occurrence)}>
              {o.text}: {BUY_AS_SHORT[o.kind]}
            </li>
          ))}
        </ul>
      ) : null}
      <details>
        <summary>How you buy it{current.length > 0 ? ` (${current.length} set)` : ''}</summary>
        {texts.length === 0 ? (
          <p className="hint">Add ingredient lines first.</p>
        ) : (
          <>
            <p className="hint" id="buy-as-hint">
              Optional. Leave a line on &ldquo;Catalog default&rdquo; unless this recipe buys it
              differently, such as garlic as a jar.
            </p>
            <ul className="buy-as-list" role="list">
              {texts.map((lineText, i) => {
                const occurrence = places[i]!;
                const id = `buy-as-${i}`;
                return (
                  <li key={id} className="field">
                    <label htmlFor={id}>{lineText}</label>
                    <select
                      id={id}
                      aria-describedby="buy-as-hint"
                      value={kindAt.get(lineKey(lineText, occurrence)) ?? ''}
                      onChange={(e) => choose(lineText, occurrence, e.target.value)}
                    >
                      {BUY_AS_CHOICES.map((choice) => (
                        <option key={choice.value} value={choice.value}>
                          {choice.label}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </details>
      {error ? (
        <p id="buyAs-error" className="error field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
