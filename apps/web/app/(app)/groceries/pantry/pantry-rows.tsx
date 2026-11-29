'use client';

import { useState, useTransition } from 'react';
import { STOCK_LASTS, STOCK_LASTS_LABELS, USES_PER_LEVEL, type StockLasts } from '@beryl/core';
import { StockLevelControl } from '../../../../components/stock-chips';
import type { PantryRow } from '../../../../lib/groceries/pantry-rows';
import { saveStockLasts } from './actions';

/** One row for each pantry item. Every control saves on tap. */
export function PantryRows({ rows }: { rows: PantryRow[] }) {
  return (
    <ul className="review-list pantry-list">
      {rows.map((row) => (
        <li key={row.id} className="review-row">
          <p className="pantry-name">{row.name}</p>
          {row.probablyLow ? (
            <p className="hint">
              {row.level === 'out' ? 'Probably out.' : 'Probably running low.'}
            </p>
          ) : null}
          <StockLevelControl ingredientId={row.id} name={row.name} initial={row.level} />
          <LastsControl ingredientId={row.id} name={row.name} initial={row.lasts} />
        </li>
      ))}
    </ul>
  );
}

/** Fast, Normal, or Slow: 2, 3, or 5 uses to a level. Saves on tap; a failed save puts the old value back. */
function LastsControl({
  ingredientId,
  name,
  initial,
}: {
  ingredientId: string;
  name: string;
  initial: StockLasts;
}) {
  const [lasts, setLasts] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const pick = (next: StockLasts) => {
    if (pending || next === lasts) return;
    const old = lasts;
    setLasts(next);
    setError(null);
    startTransition(async () => {
      try {
        const res = await saveStockLasts({ canonicalIngredientId: ingredientId, lasts: next });
        if (res.status === 'error') {
          setLasts(old);
          setError(res.message);
        }
      } catch {
        setLasts(old);
        setError('Something went wrong. Try again.');
      }
    });
  };

  return (
    <>
      <div role="group" aria-label={`How fast ${name} is used`} className="choice-row">
        {STOCK_LASTS.map((value) => (
          <button
            key={value}
            type="button"
            className="btn choice-btn"
            aria-pressed={lasts === value}
            disabled={pending}
            onClick={() => pick(value)}
          >
            {STOCK_LASTS_LABELS[value]}
          </button>
        ))}
      </div>
      <p className="hint">{USES_PER_LEVEL[lasts]} uses to a level.</p>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </>
  );
}
