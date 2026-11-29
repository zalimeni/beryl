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
import { leftoversSource } from '../../../lib/plan/leftovers-source';
import { groupMeals, isCountedMeal } from '../../../lib/plan/meals';
import { weekBasketEntries, weekBatches, weekRecipes } from '../../../lib/plan/week-groceries';
import { listPlanEntries, loadPlanWeek, type PlanEntry } from '../../../lib/plan/queries';
import { isUuid } from '../../../lib/plan/input';
import { loadLeftoversPrompt } from '../../../lib/plan/leftovers-prompt';
import { VOICE } from '../../../lib/voice/phrases';
import { listUnplannedMeals, type UnplannedMeal } from '../../../lib/cooked/queries';
import { AddToBasketButton } from '../groceries/basket-confirmation';
import { undoCookedAction } from './actions';
import { MealActionButton } from './meal-action-button';
import { LeftoversPrompt } from './leftovers-prompt';
import { MealMenu } from './meal-menu';
import { PlannedMeal, type DayTiming } from './planned-meal';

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
      // A meal counts once. Its sides and dessert are cooked with it. A note
      // (Day off, Order in pizza) is neither planned nor missed cooking.
      entries
        .filter(isCountedMeal)
        .map((entry) => ({ plannedOn: entry.plannedOn, cooked: entry.cookedId !== null })),
      unplanned.length,
      week.today,
    ),
  );

  const toAdd = weekRecipes(entries, week.today);
  // The prompt opens from a link that Cooked sends. The page checks again that
  // the setting is on and the meal is cooked, so an old link shows nothing.
  const leftoversId = typeof params.leftovers === 'string' ? params.leftovers : '';
  const leftovers = isUuid(leftoversId) ? await loadLeftoversPrompt(leftoversId) : null;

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
      {toAdd.ids.length > 0 ? (
        <div className="plan-week-groceries">
          <AddToBasketButton
            className="btn btn-primary"
            label="Add the week to groceries"
            entries={weekBasketEntries(toAdd.ids, weekBatches(entries, toAdd.ids, week.today))}
          />
          {toAdd.truncated ? (
            <p className="hint">
              That is a lot of recipes. Only the first {toAdd.ids.length} are added.
            </p>
          ) : null}
        </div>
      ) : null}
      {leftovers ? (
        <LeftoversPrompt
          entryId={leftovers.entryId}
          title={leftovers.recipeTitle}
          plannedOn={leftovers.plannedOn}
          days={leftovers.days}
          defaultDay={leftovers.defaultDay}
          hint={VOICE.noRush}
        />
      ) : null}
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
            weekStart={week.start}
            weekEntries={entries}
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
  weekStart,
  weekEntries,
  entries,
  unplanned,
}: {
  date: string;
  today: string;
  weekStart: string;
  weekEntries: readonly PlanEntry[];
  entries: readonly PlanEntry[];
  unplanned: readonly UnplannedMeal[];
}) {
  const hasMeals = entries.length > 0 || unplanned.length > 0;
  const timing: DayTiming = date < today ? 'past' : date === today ? 'today' : 'future';
  return (
    <Card as="li" className="plan-day">
      <h2 id={dayAnchor(date)} className="card-title plan-day-title">
        {dayLabel(date)}
        {date === today ? <Pill>Today</Pill> : null}
      </h2>
      {hasMeals ? (
        <ul className="plan-meals">
          {groupMeals(entries).map((meal) => {
            const source = leftoversSource(meal.main, weekEntries);
            return (
              <PlannedMeal
                key={meal.main.id}
                meal={meal}
                when={timing}
                leftoversOf={source}
                leftoversHref={source ? weekHref(weekStart, source.day) : null}
              />
            );
          })}
          {unplanned.map((meal) => (
            <li key={meal.id} className="plan-meal">
              <div className="plan-meal-main">
                <div className="plan-meal-text">
                  <Link href={`/recipes/${meal.recipeId}`}>{meal.recipeTitle}</Link>
                  <Pill tone="keep">Cooked</Pill>
                  <Pill>Not planned</Pill>
                </div>
                <MealMenu title={meal.recipeTitle}>
                  <MealActionButton
                    action={undoCookedAction}
                    name="cooked_id"
                    value={meal.id}
                    label="Undo cooked"
                    title={meal.recipeTitle}
                  />
                </MealMenu>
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
