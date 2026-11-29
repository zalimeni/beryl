'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  BATCHES,
  DEFAULT_BATCH,
  batchLabel,
  scaleLineText,
  servesText,
  type ScalableLine,
} from '@beryl/core';
import { AddToBasketButton } from '../../groceries/basket-confirmation';

const BatchContext = createContext<number>(DEFAULT_BATCH);

/**
 * Holds the batch the cook has picked on this page. It is not stored: a
 * reload starts again at 1. Everything inside reads it with no server trip.
 */
export function BatchProvider({
  servings,
  children,
}: {
  servings: number | null;
  children: ReactNode;
}) {
  const [batch, setBatch] = useState(DEFAULT_BATCH);
  const serves = servesText(servings, batch);
  return (
    <BatchContext.Provider value={batch}>
      <fieldset className="batch">
        <legend>Batch size</legend>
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
        {serves ? (
          <p className="hint" aria-live="polite">
            {serves}
          </p>
        ) : null}
      </fieldset>
      {children}
    </BatchContext.Provider>
  );
}

/**
 * One ingredient line at the chosen batch. A flagged line cannot be scaled
 * safely, so it stays as written.
 */
export function ScaledLine({ line, flagged }: { line: ScalableLine; flagged: boolean }) {
  const batch = useContext(BatchContext);
  return <>{flagged ? line.originalText : scaleLineText(line, batch)}</>;
}

/**
 * "Add to groceries" for the batch picked on this page (#390): puts the
 * recipe in the household's basket at that batch and confirms. It does not
 * open the review step.
 */
export function AddToGroceriesLink({ recipeId }: { recipeId: string }) {
  const batch = useContext(BatchContext);
  return <AddToBasketButton entries={[{ recipeId, batch }]} label="Add to groceries" />;
}
