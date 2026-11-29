'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { idle } from '../../../lib/forms';
import { dayLabel } from '../../../lib/plan/format';
import { weekHref } from '../../../lib/plan/links';
import { freezeLeftoversAction, planLeftoversAction } from './actions';

/**
 * The "Leftovers?" prompt after Cooked (#372). It never blocks: it sits above
 * the week, and "None" only closes it. Plan them picks a later day, prefilled
 * with the next free one. Freeze them plans nothing. Each answer is a form or
 * a link, so it works without JavaScript.
 */
export function LeftoversPrompt({
  entryId,
  title,
  plannedOn,
  days,
  defaultDay,
  hint,
  onNone,
}: {
  entryId: string;
  title: string;
  plannedOn: string;
  days: readonly string[];
  defaultDay: string;
  /** One short voiced line. */
  hint: string;
  /** Where the card is not on the Plan page: None closes it here instead of linking to the week. */
  onNone?: () => void;
}) {
  const [planState, plan, planning] = useActionState(planLeftoversAction, idle);
  const [freezeState, freeze, freezing] = useActionState(freezeLeftoversAction, idle);
  const selectId = `leftovers-day-${entryId}`;
  const error = planState.status === 'error' ? planState : freezeState;
  return (
    <section id="leftovers" className="card plan-leftovers" aria-labelledby="leftovers-title">
      <h2 id="leftovers-title" className="card-title">
        Leftovers?
      </h2>
      <p className="hint">
        {hint} {title} is cooked.
      </p>
      <form action={plan} className="plan-leftovers-plan">
        <input type="hidden" name="entry_id" value={entryId} />
        <label htmlFor={selectId}>Day for leftovers</label>{' '}
        <select id={selectId} name="on" defaultValue={defaultDay} disabled={planning}>
          {days.map((day) => (
            <option key={day} value={day}>
              {dayLabel(day)}
            </option>
          ))}
        </select>{' '}
        <button type="submit" className="btn btn-primary" disabled={planning}>
          Plan them
        </button>
      </form>
      <div className="plan-leftovers-other">
        <form action={freeze} className="plan-remove">
          <input type="hidden" name="entry_id" value={entryId} />
          <button type="submit" className="btn btn-secondary" disabled={freezing}>
            Freeze them
          </button>
        </form>
        {onNone ? (
          <button type="button" className="btn btn-secondary" onClick={onNone}>
            None
          </button>
        ) : (
          <Link className="btn btn-secondary" href={weekHref(plannedOn, plannedOn)}>
            None
          </Link>
        )}
      </div>
      {error.status === 'error' ? (
        <p role="alert" className="error">
          {error.message}
        </p>
      ) : null}
    </section>
  );
}
