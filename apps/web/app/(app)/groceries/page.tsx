import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '../../../components/ui/card';
import { CookPicture } from '../../../components/ui/logo';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { formatSince } from '../../../lib/groceries/format';
import { loadGroceries } from '../../../lib/groceries/queries';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { RemoveQueuedButton } from './grocery-forms';
import './groceries.css';
import { VOICE } from '../../../lib/voice/phrases';

export const metadata: Metadata = { title: 'Groceries · Beryl' };

export default async function GroceriesPage() {
  // Convenience check. It uses the same roles that decide who sees the tab.
  // RLS guards every query. The check and the queries start together.
  const [, view] = await Promise.all([requireRole(TAB_ROLES.groceries), loadGroceries()]);
  const now = new Date();
  const synced = formatSince(view.lastSync.last_push_at, now);

  return (
    <Page>
      <p className="hint">
        {synced === null
          ? 'Not synced yet. The list comes from Reminders, through the sync Shortcut on a phone.'
          : `Last synced ${synced}. The list comes from Reminders.`}
      </p>

      <section aria-labelledby="open-heading">
        <h2 id="open-heading">On the list</h2>
        {view.open.length === 0 ? (
          <div className="empty">
            <CookPicture pose="thumbs-up" size={120} />
            <p>Nothing on the list just now. Here is how to fill it.</p>
            <ol className="grocery-steps">
              <li>
                Plan some meals on <Link href="/plan">Plan</Link>, or open a recipe.
              </li>
              <li>Press &quot;Add to groceries&quot;.</li>
              <li>Check the list.</li>
              <li>Press &quot;Send to list&quot;.</li>
              <li>On your iPhone, run the &quot;Beryl to Groceries&quot; Shortcut.</li>
            </ol>
          </div>
        ) : (
          <Card>
            <ul className="grocery-list">
              {view.open.map((item) => (
                <li key={item.id}>
                  <span>{item.title}</span>
                  {item.notes ? <span className="hint"> {item.notes}</span> : null}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      {view.queued.length > 0 ? (
        <section aria-labelledby="queue-heading">
          <h2 id="queue-heading">Waiting for the next sync</h2>
          <p className="hint">These go to Reminders at the next sync.</p>
          <ul className="grocery-list grocery-queue">
            {view.queued.map((item) => (
              <li key={item.id}>
                <span>{item.title}</span>
                <RemoveQueuedButton id={item.id} title={item.title} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="bought-heading">
        <h2 id="bought-heading">Recently bought</h2>
        {view.bought.length === 0 ? (
          <p>{VOICE.nothingHereYet}</p>
        ) : (
          <ul className="grocery-list">
            {view.bought.map((item) => {
              const when = formatSince(item.completed_at, now);
              return (
                <li key={item.id}>
                  <span>{item.title}</span>
                  {when ? <span className="hint"> {when}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Page>
  );
}
