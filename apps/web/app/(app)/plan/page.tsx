import type { Metadata } from 'next';
import Link from 'next/link';
import { addDays } from '@beryl/core';
import { Card } from '../../../components/ui/card';
import { Page } from '../../../components/ui/page';
import { Pill } from '../../../components/ui/pill';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { dayLabel, weekRangeLabel } from '../../../lib/plan/format';
import { dayAnchor, pickHref, weekHref } from '../../../lib/plan/links';
import { SLOT_LABELS } from '../../../lib/plan/options';
import { listPlanEntries, loadPlanWeek, type PlanEntry } from '../../../lib/plan/queries';
import { RemoveMealButton } from './remove-meal-button';

export const metadata: Metadata = { title: 'Plan · Beryl' };

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

export default async function PlanPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // Convenience check. It uses the same roles that decide who sees the tab.
  const [, params] = await Promise.all([requireRole(TAB_ROLES.plan), searchParams]);
  const week = await loadPlanWeek(params.week);
  const last = addDays(week.start, 6);
  const entries = await listPlanEntries(week.start, last);

  return (
    <Page>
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
        <p className="hint">Nothing planned for this week yet. Add a meal to any day.</p>
      ) : null}

      <ol className="plan-days">
        {week.days.map((day) => (
          <Day
            key={day}
            date={day}
            isToday={day === week.today}
            entries={entries.filter((entry) => entry.plannedOn === day)}
          />
        ))}
      </ol>
    </Page>
  );
}

function Day({
  date,
  isToday,
  entries,
}: {
  date: string;
  isToday: boolean;
  entries: readonly PlanEntry[];
}) {
  return (
    <Card as="li" className="plan-day">
      <h2 id={dayAnchor(date)} className="card-title plan-day-title">
        {dayLabel(date)}
        {isToday ? <Pill>Today</Pill> : null}
      </h2>
      {entries.length > 0 ? (
        <ul className="plan-meals">
          {entries.map((entry) => (
            <li key={entry.id} className="plan-meal">
              <div className="plan-meal-text">
                <Link href={`/recipes/${entry.recipeId}`}>{entry.recipeTitle}</Link>
                <Pill>{SLOT_LABELS[entry.slot]}</Pill>
              </div>
              <div className="plan-meal-actions">
                <Link className="btn btn-secondary" href={pickHref(date, entry.id)}>
                  Swap<span className="visually-hidden"> {entry.recipeTitle}</span>
                </Link>
                <RemoveMealButton entryId={entry.id} title={entry.recipeTitle} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Link className="btn btn-dashed" href={pickHref(date)}>
        Add a meal<span className="visually-hidden"> on {dayLabel(date)}</span>
      </Link>
    </Card>
  );
}
