'use client';

import { useActionState, useEffect, useState } from 'react';
import { idle } from '../../../lib/forms';
import { DIDNT_STORAGE_KEY, addDidnt, parseDidnt } from '../../../lib/plan/yesterday';
import { markCookedAction } from './actions';

function readDidnt(): string[] {
  try {
    return parseDidnt(window.localStorage.getItem(DIDNT_STORAGE_KEY));
  } catch {
    // Storage can be blocked. Then the row stays until the meal is marked.
    return [];
  }
}

function writeDidnt(ids: string[]): void {
  try {
    window.localStorage.setItem(DIDNT_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // See readDidnt.
  }
}

/**
 * One small row at the top of today's card for a meal planned yesterday that
 * nobody marked (#446). Cooked marks it with the same action as the card
 * button, so the row is dated yesterday and then goes. Didn't records
 * nothing: the device remembers the answer and the row hides.
 */
export function YesterdayRow({ entryId, title }: { entryId: string; title: string }) {
  const [state, action, pending] = useActionState(markCookedAction, idle);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    // Read after mount so the server and first client render agree.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(readDidnt().includes(entryId));
  }, [entryId]);
  if (hidden) return null;
  return (
    <div className="plan-yesterday">
      <p className="plan-yesterday-text">
        Yesterday: <strong>{title}</strong>
      </p>
      <div className="plan-yesterday-actions">
        <form action={action}>
          <input type="hidden" name="entry_id" value={entryId} />
          <button type="submit" className="btn btn-secondary" disabled={pending}>
            Cooked<span className="visually-hidden"> {title}, yesterday</span>
          </button>
        </form>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            writeDidnt(addDidnt(readDidnt(), entryId));
            setHidden(true);
          }}
        >
          Didn&apos;t<span className="visually-hidden"> cook {title} yesterday</span>
        </button>
      </div>
      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
