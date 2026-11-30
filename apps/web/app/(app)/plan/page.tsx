import type { Metadata } from 'next';
import Link from 'next/link';
import { addDays, canLogCookedOn, planVersusActual, type FocusLabel } from '@beryl/core';
import { PageIntro } from '../../../components/page-intro';
import { CookPicture } from '../../../components/ui/logo';
import { Page } from '../../../components/ui/page';
import { Pill } from '../../../components/ui/pill';
import { pickIntro } from '../../../lib/voice/intros';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { foldSummary, splitWeek } from '../../../lib/plan/fold';
import { dayLabel, dayName, planVersusActualLabel, weekRangeLabel } from '../../../lib/plan/format';
import { dayAnchor, logHref, pickHref, weekHref } from '../../../lib/plan/links';
import { leftoversSource } from '../../../lib/plan/leftovers-source';
import { groupMeals, isCountedMeal } from '../../../lib/plan/meals';
import { weekBasketEntries, weekBatches, weekRecipes } from '../../../lib/plan/week-groceries';
import { listPlanEntries, loadPlanWeek, type PlanEntry } from '../../../lib/plan/queries';
import { isUuid } from '../../../lib/plan/input';
import { loadLeftoversPrompt } from '../../../lib/plan/leftovers-prompt';
import { yesterdayUnmarked } from '../../../lib/plan/yesterday';
import { VOICE } from '../../../lib/voice/phrases';
import { listUnplannedMeals, type UnplannedMeal } from '../../../lib/cooked/queries';
import { cx } from '../../../lib/ui/cx';
import { AddToBasketButton } from '../groceries/basket-confirmation';
import { undoCookedAction } from './actions';
import { EarlierDays } from './earlier-days';
import { MealActionButton } from './meal-action-button';
import { LeftoversPrompt } from './leftovers-prompt';
import { MealMenu } from './meal-menu';
import { PlanFocus } from './plan-focus';
import { YesterdayRow } from './yesterday-row';
import { PlannedMeal, type DayTiming } from './planned-meal';

/** The id of a day's card. The focus card is the one that the page scrolls to. */
function focusCardId(date: string): string {
  return `plan-card-${date}`;
}

export const metadata: Metadata = { title: 'Plan · Beryl' };

// The intro line is picked at random for each visit, and the day in focus moves
// at 10pm and 4am household time, so never cache the page.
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
  // Yesterday's unmarked meals ask on today's card (#446). Yesterday is in the
  // week before when today is the first day, so that day is read on its own.
  const yesterday = addDays(week.today, -1);
  const holdsToday = week.start <= week.today && week.today <= last;
  const yesterdayEntries = !holdsToday
    ? []
    : yesterday >= week.start
      ? entries
      : await listPlanEntries(yesterday, yesterday);
  const askYesterday = yesterdayUnmarked(yesterdayEntries, yesterday);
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

  const split = splitWeek(week.days, week.focus.focusDate);
  const renderDay = (day: string) => (
    <Day
      key={day}
      date={day}
      today={week.today}
      focus={week.holdsToday && day === week.focus.focusDate ? week.focus.label : null}
      weekStart={week.start}
      weekEntries={entries}
      entries={entries.filter((entry) => entry.plannedOn === day)}
      unplanned={unplanned.filter((meal) => meal.cookedOn === day)}
      yesterday={day === week.today ? askYesterday : []}
    />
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

      <PlanFocus
        focusDate={week.focus.focusDate}
        label={week.focus.label}
        today={week.today}
        timeZone={week.timeZone}
        current={week.holdsToday}
        cardId={focusCardId(week.focus.focusDate)}
      />
      {split.folded.length > 0 ? (
        <EarlierDays
          title={split.kind === 'past' ? 'Past week' : 'Earlier this week'}
          summary={foldSummary(
            split.folded,
            entries,
            unplanned.filter((meal) => split.folded.includes(meal.cookedOn)).length,
          )}
        >
          <ol className="plan-days plan-days-earlier">{split.folded.map(renderDay)}</ol>
        </EarlierDays>
      ) : null}
      {split.shown.length > 0 ? <ol className="plan-days">{split.shown.map(renderDay)}</ol> : null}
    </Page>
  );
}

function Day({
  date,
  today,
  focus,
  weekStart,
  weekEntries,
  entries,
  unplanned,
  yesterday,
}: {
  date: string;
  today: string;
  /** How the card in focus is called, or null for any other card. */
  focus: FocusLabel | null;
  weekStart: string;
  weekEntries: readonly PlanEntry[];
  entries: readonly PlanEntry[];
  unplanned: readonly UnplannedMeal[];
  /** Meals planned yesterday that were not marked. Only today's card gets any. */
  yesterday: readonly PlanEntry[];
}) {
  const hasMeals = entries.length > 0 || unplanned.length > 0;
  const timing: DayTiming = date < today ? 'past' : date === today ? 'today' : 'future';
  return (
    <li
      id={focusCardId(date)}
      className={cx('card', 'plan-day', focus !== null && 'plan-day-focus')}
      aria-current={focus !== null ? 'date' : undefined}
    >
      <h2 id={dayAnchor(date)} className="card-title plan-day-title">
        {dayLabel(date)}
        {focus === 'today' ? <span className="pill plan-day-badge">Today</span> : null}
        {focus === 'dayName' ? <span className="pill plan-day-badge">{dayName(date)}</span> : null}
      </h2>
      {yesterday.map((entry) => (
        <YesterdayRow key={entry.id} entryId={entry.id} title={entry.recipeTitle} />
      ))}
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
    </li>
  );
}
