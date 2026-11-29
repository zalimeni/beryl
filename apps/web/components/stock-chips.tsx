'use client';

import { useState, useTransition } from 'react';
import { STOCK_LEVEL_LABELS, STOCK_LEVELS, type StockLevel } from '@beryl/core';
import { saveStockLevel } from '../app/(app)/groceries/pantry/actions';

/**
 * The level chips (#436): Plenty, Some, Running low, Out. One component for
 * the grocery review (inside "Adjust"), the Pantry page, and the recipe page.
 * `buyNow` words the last chip "Out, buy now", as in the review, where it
 * ticks Need it at once.
 */
export function StockChips({
  name,
  value,
  onPick,
  disabled,
  buyNow,
}: {
  name: string;
  /** The chip that is pressed, or null for none. */
  value: StockLevel | null;
  onPick: (level: StockLevel) => void;
  disabled?: boolean;
  buyNow?: boolean;
}) {
  return (
    <div role="group" aria-label={`Stock of ${name}`} className="choice-row stock-chips">
      {STOCK_LEVELS.map((level) => (
        <button
          key={level}
          type="button"
          className="btn choice-btn"
          aria-pressed={value === level}
          disabled={disabled}
          onClick={() => onPick(level)}
        >
          {level === 'out' && !buyNow ? 'Out' : STOCK_LEVEL_LABELS[level]}
        </button>
      ))}
    </div>
  );
}

/**
 * Chips that save on tap, with no Save button. The new level shows at once.
 * A failed save shows a plain error and puts the old level back.
 */
export function StockLevelControl({
  ingredientId,
  name,
  initial,
  onChange,
}: {
  ingredientId: string;
  name: string;
  initial: StockLevel | null;
  /** Called with the level that shows, including when a failed save puts the old one back. */
  onChange?: (level: StockLevel | null) => void;
}) {
  const [level, setLevel] = useState<StockLevel | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pick = (next: StockLevel) => {
    if (pending || next === level) return;
    const old = level;
    setLevel(next);
    onChange?.(next);
    setError(null);
    startTransition(async () => {
      try {
        const res = await saveStockLevel({ canonicalIngredientId: ingredientId, level: next });
        if (res.status === 'error') {
          setLevel(old);
          onChange?.(old);
          setError(res.message);
        }
      } catch {
        setLevel(old);
        onChange?.(old);
        setError('Something went wrong. Try again.');
      }
    });
  };

  return (
    <>
      <StockChips name={name} value={level} onPick={pick} disabled={pending} />
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </>
  );
}
