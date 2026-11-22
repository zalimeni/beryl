import type { Metadata } from 'next';
import Link from 'next/link';
import { addDays, canLogCookedOn, planVersusActual } from '@beryl/core';
import { PageIntro } from '../../../components/page-intro';
import { Card } from '../../../components/ui/card';
import { CookPicture } from '../../../components/ui/logo';
import { Page } from '../../../components/ui/page';
import { Pill } from '../../../components/ui/pill';
import { pickIntro } from '../../../lib/voice/intros';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { dayLabel, planVersusActualLabel, weekRangeLabel } from '../../../lib/plan/format';
import { dayAnchor, logHref, pickHref, weekHref } from '../../../lib/plan/links';
import { SLOT_LABELS } from '../../../lib/plan/options';
import { listPlanEntries, loadPlanWeek, type PlanEntry } from '../../../lib/plan/queries';
import { listUnplannedMeals, type UnplannedMeal } from '../../../lib/cooked/queries';
import { markCookedAction, undoCookedAction } from './actions';
import { MealActionButton } from './meal-action-button';
import { RemoveMealButton } from './remove-meal-button';

export const metadata: Metadata = { title: 'Plan · Beryl' };

// The intro line is picked at random for each visit, so never cache the page.
export const dynamic = 'force-dynamic';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

export default async function PlanPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // Convenience check. It uses the same roles that decide who sees the tab.
  const [, params] = await Promise.all([requireRole(TAB_ROLES.plan), searchParams]);
  const intro = pickIntro('plan');
  const week = await loadPlanWeek(params.week);
  const last = addDays(week.start, 6);
  const [entries, unplanned] = await Promise.all([
    listPlanEntries(week.start, last),
    listUnplannedMeals(week.start, last),
  ]);
  const summary = planVersusActualLabel(
    planVersusActual(
      entries.map((entry) => ({ plannedOn: entry.plannedOn, cooked: entry.cookedId !== null })),
      unplanned.length,
      week.today,
    ),
  );

  return (
    <Page>
      <PageIntro pose="notepad" picture={entries.length > 0}>
        {intro}
      </PageIntro>
      <nav className="plan-week-nav" aria-label="Weeks">
        <Link className="btn btn-secondary" href={weekHref(week.previous)}>
          Previous week
        </Link>
        <Link className="btn btn-secondary" href={weekHref(week.next)}>
          Next week
        </Link>
      </nav>
      <p className="plan-week-range">
        {weekRangeLabel(week.start, last)}
        {week.holdsToday ? null : (
          <>
            {' '}
            <Link href="/plan">Back to this week</Link>
          </>
        )}
      </p>
      {entries.length === 0 ? (
        <div className="empty">
          <CookPicture pose="notepad" size={120} />
          <p>Nothing planned for this week yet. Add a meal to any day.</p>
        </div>
      ) : null}
      {summary ? <p className="plan-summary">{summary}</p> : null}

      <ol className="plan-days">
        {week.days.map((day) => (
          <Day
            key={day}
            date={day}
            today={week.today}
            entries={entries.filter((entry) => entry.plannedOn === day)}
            unplanned={unplanned.filter((meal) => meal.cookedOn === day)}
          />
        ))}
      </ol>
    </Page>
  );
}

function Day({
  date,
  today,
  entries,
  unplanned,
}: {
  date: string;
  today: string;
  entries: readonly PlanEntry[];
  unplanned: readonly UnplannedMeal[];
}) {
  const hasMeals = entries.length > 0 || unplanned.length > 0;
  return (
    <Card as="li" className="plan-day">
      <h2 id={dayAnchor(date)} className="card-title plan-day-title">
        {dayLabel(date)}
        {date === today ? <Pill>Today</Pill> : null}
      </h2>
      {hasMeals ? (
        <ul className="plan-meals">
          {entries.map((entry) => (
            <PlannedMeal key={entry.id} entry={entry} isPast={date < today} />
          ))}
          {unplanned.map((meal) => (
            <li key={meal.id} className="plan-meal">
              <div className="plan-meal-text">
                <Link href={`/recipes/${meal.recipeId}`}>{meal.recipeTitle}</Link>
                <Pill tone="keep">Cooked</Pill>
                <Pill>Not planned</Pill>
              </div>
              <div className="plan-meal-actions">
                <MealActionButton
                  action={undoCookedAction}
                  name="cooked_id"
                  value={meal.id}
                  label="Undo cooked"
                  title={meal.recipeTitle}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="plan-day-actions">
        <Link className="btn btn-dashed" href={pickHref(date)}>
          Add a meal<span className="visually-hidden"> on {dayLabel(date)}</span>
        </Link>
        {canLogCookedOn(date, today) ? (
          <Link className="btn btn-dashed" href={logHref(date)}>
            Log a cooked meal<span className="visually-hidden"> on {dayLabel(date)}</span>
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

/**
 * One planned meal. Cooked meals show a Cooked label and an undo. A past
 * meal that was not cooked stays visible with a Not cooked label.
 */
function PlannedMeal({ entry, isPast }: { entry: PlanEntry; isPast: boolean }) {
  return (
    <li className="plan-meal">
      <div className="plan-meal-text">
        <Link href={`/recipes/${entry.recipeId}`}>{entry.recipeTitle}</Link>
        <Pill>{SLOT_LABELS[entry.slot]}</Pill>
        {entry.cookedId ? <Pill tone="keep">Cooked</Pill> : null}
        {!entry.cookedId && isPast ? <Pill tone="retired">Not cooked</Pill> : null}
      </div>
      <div className="plan-meal-actions">
        {entry.cookedId ? (
          <MealActionButton
            action={undoCookedAction}
            name="cooked_id"
            value={entry.cookedId}
            label="Undo cooked"
            title={entry.recipeTitle}
          />
        ) : (
          <>
            <MealActionButton
              action={markCookedAction}
              name="entry_id"
              value={entry.id}
              label="Cooked"
              title={entry.recipeTitle}
              primary
            />
            <Link className="btn btn-secondary" href={pickHref(entry.plannedOn, entry.id)}>
              Swap<span className="visually-hidden"> {entry.recipeTitle}</span>
            </Link>
          </>
        )}
        <RemoveMealButton entryId={entry.id} title={entry.recipeTitle} />
      </div>
    </li>
  );
}
