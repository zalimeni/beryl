import Link from 'next/link';
import { batchTimes } from '@beryl/core';
import { Pill } from '../../../components/ui/pill';
import { canBeCooked, canHaveBatch, extraLabel, type Meal } from '../../../lib/plan/meals';
import { pickExtraHref, pickHref } from '../../../lib/plan/links';
import { noteKindLabel } from '../../../lib/plan/notes';
import { SLOT_LABELS } from '../../../lib/plan/options';
import type { PlanEntry } from '../../../lib/plan/queries';
import { markCookedAction, undoCookedAction } from './actions';
import { BatchForm } from './batch-form';
import { MealActionButton } from './meal-action-button';
import { RemoveMealButton } from './remove-meal-button';

/**
 * One planned meal: the main, then its sides and dessert under it. Cooked
 * meals show a Cooked label and an undo. A past meal that was not cooked
 * stays visible with a Not cooked label. A meal is cooked in one tap, with
 * its extras, so sides and dessert are added only before that.
 */
export function PlannedMeal({ meal, isPast }: { meal: Meal<PlanEntry>; isPast: boolean }) {
  const { main, extras } = meal;
  // A note (Day off, Order in pizza) has no recipe: no link, Cooked, Swap, or
  // extras, only Remove. The text is the household's own, shown as text.
  if (main.recipeId === null) {
    const label = main.note ?? '';
    return (
      <li className="plan-meal">
        <div className="plan-meal-main">
          <div className="plan-meal-text">
            <span className="plan-note">{label}</span>
            <Pill>{noteKindLabel(main.slot, SLOT_LABELS[main.slot])}</Pill>
          </div>
          <div className="plan-meal-actions">
            <RemoveMealButton entryId={main.id} title={label} />
          </div>
        </div>
      </li>
    );
  }
  return (
    <li className="plan-meal">
      <div className="plan-meal-main">
        <div className="plan-meal-text">
          <Link href={`/recipes/${main.recipeId}`}>{main.recipeTitle}</Link>
          <Pill>{SLOT_LABELS[main.slot]}</Pill>
          {main.batch !== 1 ? <Pill>{batchTimes(main.batch)}</Pill> : null}
          {main.cookedId ? <Pill tone="keep">Cooked</Pill> : null}
          {!main.cookedId && isPast && canBeCooked(main) ? (
            <Pill tone="retired">Not cooked</Pill>
          ) : null}
        </div>
        <div className="plan-meal-actions">
          {main.cookedId ? (
            <MealActionButton
              action={undoCookedAction}
              name="cooked_id"
              value={main.cookedId}
              label="Undo cooked"
              title={main.recipeTitle}
            />
          ) : (
            <>
              {canBeCooked(main) ? (
                <MealActionButton
                  action={markCookedAction}
                  name="entry_id"
                  value={main.id}
                  label="Cooked"
                  title={main.recipeTitle}
                  primary
                />
              ) : null}
              <Link className="btn btn-secondary" href={pickHref(main.plannedOn, main.id)}>
                Swap<span className="visually-hidden"> {main.recipeTitle}</span>
              </Link>
            </>
          )}
          {main.cookedId ? null : <RemoveMealButton entryId={main.id} title={main.recipeTitle} />}
        </div>
      </div>

      {extras.length > 0 ? (
        <ul className="plan-extras" aria-label={`With ${main.recipeTitle}`}>
          {extras.map((extra) => (
            <li key={extra.id} className="plan-extra">
              <div className="plan-meal-text">
                <Link href={`/recipes/${extra.recipeId}`}>{extra.recipeTitle}</Link>
                {extraLabel(extra.courses) ? <Pill>{extraLabel(extra.courses)}</Pill> : null}
                {extra.cookedId ? <Pill tone="keep">Cooked</Pill> : null}
              </div>
              {extra.cookedId ? null : (
                <div className="plan-meal-actions">
                  <RemoveMealButton entryId={extra.id} title={extra.recipeTitle} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {canHaveBatch(main) ? (
        <BatchForm entryId={main.id} batch={main.batch} title={main.recipeTitle} />
      ) : null}

      {main.cookedId ? null : (
        <div className="plan-meal-add">
          <Link className="btn btn-dashed" href={pickExtraHref(main.plannedOn, main.id, 'side')}>
            Add a side<span className="visually-hidden"> to {main.recipeTitle}</span>
          </Link>
          <Link className="btn btn-dashed" href={pickExtraHref(main.plannedOn, main.id, 'dessert')}>
            Add dessert<span className="visually-hidden"> to {main.recipeTitle}</span>
          </Link>
        </div>
      )}
    </li>
  );
}
