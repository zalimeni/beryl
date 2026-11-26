import type { Metadata } from 'next';
import Link from 'next/link';
import { Card } from '../../../components/ui/card';
import { CookPicture } from '../../../components/ui/logo';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { formatLine, formatSince } from '../../../lib/groceries/format';
import { loadGroceries } from '../../../lib/groceries/queries';
import { loadSharePayload } from '../../../lib/groceries/share';
import type { GroceryLineRow } from '../../../lib/groceries/types';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { RemoveQueuedButton } from './grocery-forms';
import { SendNow } from './send-now';
import './groceries.css';
import { VOICE } from '../../../lib/voice/phrases';

export const metadata: Metadata = { title: 'Groceries · Beryl' };

const HAND_ITEMS_NOTE = 'Items added by hand in Reminders do not show here.';

function recipeParts(line: GroceryLineRow): string[] {
  return line.recipeTitles.length > 0 ? [line.recipeTitles.join(', ')] : [];
}

function LineList({
  lines,
  now,
  showWhen = false,
  canRemove = false,
}: {
  lines: GroceryLineRow[];
  now: Date;
  showWhen?: boolean;
  canRemove?: boolean;
}) {
  return (
    <Card flush className="grocery-card">
      <ul className="grocery-list">
        {lines.map((line) => {
          const { text, label } = formatLine(line);
          const when = showWhen ? formatSince(line.status_at, now) : null;
          const sub = [when ? `${label}, ${when}` : label, ...recipeParts(line)].join(' · ');
          return (
            <li key={line.id} className="grocery-row">
              <div className="grocery-row-text">
                <p className="grocery-row-title">{text}</p>
                <p className="hint grocery-row-sub">{sub}</p>
              </div>
              {canRemove && line.status === 'pending' ? (
                <RemoveQueuedButton id={line.id} title={text} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default async function GroceriesPage() {
  // Convenience check. It uses the same roles that decide who sees the tab.
  // RLS guards every query. The check and the queries start together.
  const [, view, share] = await Promise.all([
    requireRole(TAB_ROLES.groceries),
    loadGroceries(),
    loadSharePayload().catch((error: unknown) => {
      console.error('groceries: load share text failed', {
        code: (error as { cause?: { code?: string } }).cause?.code,
      });
      return null;
    }),
  ]);
  const now = new Date();
  const synced = formatSince(view.lastSync.last_push_at, now);
  const empty = view.waiting.length + view.onList.length + view.bought.length === 0;

  return (
    <Page>
      <p className="hint">
        {synced === null
          ? 'Not synced yet. Beryl lines go to Reminders through the sync Shortcut on a phone.'
          : `Last synced ${synced}.`}
      </p>

      {empty ? (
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
            <li>Share the list to the &quot;Beryl to Groceries&quot; Shortcut.</li>
          </ol>
          <p className="hint">{HAND_ITEMS_NOTE}</p>
        </div>
      ) : (
        <>
          {view.waiting.length > 0 ? (
            <section aria-labelledby="waiting-heading">
              <h2 id="waiting-heading">Waiting</h2>
              <p className="hint">These go to Reminders when you press Send now.</p>
              <LineList lines={view.waiting} now={now} canRemove />
              <SendNow
                text={share?.text ?? null}
                count={share?.count ?? 0}
                rest={share?.rest ?? 0}
              />
            </section>
          ) : null}

          <section aria-labelledby="on-list-heading">
            <h2 id="on-list-heading">On the list</h2>
            {view.onList.length === 0 ? (
              <p>{VOICE.nothingHereYet}</p>
            ) : (
              <LineList lines={view.onList} now={now} />
            )}
          </section>

          <section aria-labelledby="bought-heading">
            <h2 id="bought-heading">Recently bought</h2>
            {view.bought.length === 0 ? (
              <p>{VOICE.nothingHereYet}</p>
            ) : (
              <LineList lines={view.bought} now={now} showWhen />
            )}
          </section>

          <p className="hint">{HAND_ITEMS_NOTE}</p>
        </>
      )}
    </Page>
  );
}
