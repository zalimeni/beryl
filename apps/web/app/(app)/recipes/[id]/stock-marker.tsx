'use client';

import { useId, useState } from 'react';
import { STOCK_LEVEL_LABELS, type StockLevel } from '@beryl/core';
import { StockLevelControl } from '../../../../components/stock-chips';

/**
 * A small level marker on a pantry ingredient line (#436). It shows the
 * estimated level ("Some", or "Stock?" when none is set). Tapping it opens
 * the level chips under the line, which save on tap.
 */
export function StockMarker({
  ingredientId,
  name,
  level,
}: {
  ingredientId: string;
  name: string;
  /** The estimated level now, or null when no answer is kept. */
  level: StockLevel | null;
}) {
  const [shown, setShown] = useState<StockLevel | null>(level);
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <>
      <button
        type="button"
        className="kind-marker stock-marker"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="visually-hidden">Stock of {name}: </span>
        {shown ? STOCK_LEVEL_LABELS[shown] : 'Stock?'}
      </button>
      {open ? (
        <div id={panel} className="stock-panel">
          <StockLevelControl
            ingredientId={ingredientId}
            name={name}
            initial={shown}
            onChange={setShown}
          />
        </div>
      ) : null}
    </>
  );
}
