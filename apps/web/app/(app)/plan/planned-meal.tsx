import Link from 'next/link';
import { batchTimes } from '@beryl/core';
import { Pill } from '../../../components/ui/pill';
import { dayLabel } from '../../../lib/plan/format';
import type { LeftoversSource } from '../../../lib/plan/leftovers-source';
import { canBeCooked, canHaveBatch, extraLabel, type Meal } from '../../../lib/plan/meals';
import { pickExtraHref, pickHref } from '../../../lib/plan/links';
import { noteKindLabel } from '../../../lib/plan/notes';
import { SLOT_LABELS } from '../../../lib/plan/options';
import type { PlanEntry } from '../../../lib/plan/queries';
import { markCookedAction, undoCookedAction } from './actions';
import { BatchForm } from './batch-form';
import { MealActionButton } from './meal-action-button';
import { MealMenu } from './meal-menu';
import { RemoveMealButton } from './remove-meal-button';

/** Where a day is against today. A meal gets its Cooked button only on today or a past day. */
export type DayTiming = 'past' | 'today' | 'future';

/**
 * One planned meal: the main, then its sides and dessert under it. A card
 * has one full-width main button (Cooked, for a recipe or frozen meal that
 * is not cooked and not on a future day), the batch chips, and a ⋯ menu
 * that holds everything else: Swap, Remove, Add a side, Add dessert, Undo
 * cooked, and Remove for each side or dessert. Cooked meals show a Cooked
 * label. A past meal that was not cooked stays visible with a Not cooked
 * label. A meal is cooked in one tap, with its extras, so sides and dessert
 * are added only before that.
 */
export function PlannedMeal({
  meal,
  when,
  leftoversOf = null,
  leftoversHref = null,
}: {
  meal: Meal<PlanEntry>;
  when: DayTiming;
  /** For Leftovers: the meal they came from, when it is known. */
  leftoversOf?: LeftoversSource | null;
  /** The address of the source day on the week page. */
  leftoversHref?: string | null;
}) {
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
          <MealMenu title={label}>
            <RemoveMealButton entryId={main.id} title={label} />
          </MealMenu>
        </div>
      </li>
    );
  }
  const showCooked = !main.cookedId && canBeCooked(main) && when !== 'future';
  return (
    <li className="plan-meal">
      <div className="plan-meal-main">
        <div className="plan-meal-text">
          <Link href={`/recipes/${main.recipeId}`}>{main.recipeTitle}</Link>
          <Pill>{SLOT_LABELS[main.slot]}</Pill>
          {main.batch !== 1 && !canHaveBatch(main) ? <Pill>{batchTimes(main.batch)}</Pill> : null}
          {main.cookedId ? <Pill tone="keep">Cooked</Pill> : null}
          {!main.cookedId && when === 'past' && canBeCooked(main) ? (
            <Pill tone="retired">Not cooked</Pill>
          ) : null}
        </div>
        <MealMenu title={main.recipeTitle}>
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
              <Link className="btn btn-secondary" href={pickHref(main.plannedOn, main.id)}>
                Swap<span className="visually-hidden"> {main.recipeTitle}</span>
              </Link>
              <Link
                className="btn btn-secondary"
                href={pickExtraHref(main.plannedOn, main.id, 'side')}
              >
                Add a side<span className="visually-hidden"> to {main.recipeTitle}</span>
              </Link>
              <Link
                className="btn btn-secondary"
                href={pickExtraHref(main.plannedOn, main.id, 'dessert')}
              >
                Add dessert<span className="visually-hidden"> to {main.recipeTitle}</span>
              </Link>
              {extras.map((extra) =>
                extra.cookedId ? null : (
                  <RemoveMealButton
                    key={extra.id}
                    entryId={extra.id}
                    title={extra.recipeTitle}
                    showTitle
                  />
                ),
              )}
              <RemoveMealButton entryId={main.id} title={main.recipeTitle} />
            </>
          )}
        </MealMenu>
      </div>

      {leftoversOf && leftoversHref ? (
        <p className="plan-leftovers-of">
          <Link href={leftoversHref}>
            Leftovers of {leftoversOf.recipeTitle} ({dayLabel(leftoversOf.day)})
          </Link>
        </p>
      ) : null}

      {extras.length > 0 ? (
        <ul className="plan-extras" aria-label={`With ${main.recipeTitle}`}>
          {extras.map((extra) => (
            <li key={extra.id} className="plan-extra">
              <div className="plan-meal-text">
                <Link href={`/recipes/${extra.recipeId}`}>{extra.recipeTitle}</Link>
                {extraLabel(extra.courses) ? <Pill>{extraLabel(extra.courses)}</Pill> : null}
                {extra.cookedId ? <Pill tone="keep">Cooked</Pill> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {showCooked ? (
        <MealActionButton
          action={markCookedAction}
          name="entry_id"
          value={main.id}
          label="Cooked"
          title={main.recipeTitle}
          primary
          wide
        />
      ) : null}

      {canHaveBatch(main) ? (
        <BatchForm entryId={main.id} batch={main.batch} title={main.recipeTitle} />
      ) : null}
    </li>
  );
}
