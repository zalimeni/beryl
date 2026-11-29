'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  BATCHES,
  DEFAULT_BATCH,
  batchLabel,
  scaleLineText,
  servesText,
  type ScalableLine,
} from '@beryl/core';
import { AddToBasketButton } from '../../groceries/basket-confirmation';

interface BatchValue {
  batch: number;
  setBatch: (batch: number) => void;
  servings: number | null;
}

const BatchContext = createContext<BatchValue>({
  batch: DEFAULT_BATCH,
  setBatch: () => {},
  servings: null,
});

/**
 * Holds the batch the cook has picked on this page. It is not stored: a
 * reload starts again at 1. It draws nothing itself: the chips
 * (`BatchChips`), the "serves" note (`ServesNote`), the scaled lines, and the
 * "Add to groceries" button read it, each where the page places it.
 */
export function BatchProvider({
  servings,
  children,
}: {
  servings: number | null;
  children: ReactNode;
}) {
  const [batch, setBatch] = useState(DEFAULT_BATCH);
  const value = useMemo(() => ({ batch, setBatch, servings }), [batch, servings]);
  return <BatchContext.Provider value={value}>{children}</BatchContext.Provider>;
}

/** The batch chips in one row, each a 44px target. */
export function BatchChips() {
  const { batch, setBatch } = useContext(BatchContext);
  return (
    <fieldset className="batch">
      <legend className="visually-hidden">Batch size</legend>
      <div className="choice-row">
        {BATCHES.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={choice === batch}
            aria-label={`Batch ${batchLabel(choice)}`}
            className="btn choice-btn"
            onClick={() => setBatch(choice)}
          >
            {`×${batchLabel(choice)}`}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** "Serves 4", or "Serves 4 · ×2 = 8" at another batch. Nothing without servings. */
export function ServesNote() {
  const { batch, servings } = useContext(BatchContext);
  const serves = servesText(servings, batch);
  if (!serves) return null;
  return (
    <span className="serves-note" aria-live="polite">
      {serves}
    </span>
  );
}

/**
 * One ingredient line at the chosen batch. A flagged line cannot be scaled
 * safely, so it stays as written.
 */
export function ScaledLine({ line, flagged }: { line: ScalableLine; flagged: boolean }) {
  const { batch } = useContext(BatchContext);
  return <>{flagged ? line.originalText : scaleLineText(line, batch)}</>;
}

/**
 * "Add to groceries" for the batch picked on this page (#390): puts the
 * recipe in the household's basket at that batch and confirms. It does not
 * open the review step.
 */
export function AddToGroceriesLink({ recipeId }: { recipeId: string }) {
  const { batch } = useContext(BatchContext);
  return <AddToBasketButton entries={[{ recipeId, batch }]} label="Add to groceries" />;
}
