import type { Metadata } from 'next';
import { Notice } from '../../../../components/ui/notice';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { loadPantry } from '../../../../lib/groceries/pantry';
import { TAB_ROLES } from '../../../../lib/nav/tabs';
import { PantryRows } from './pantry-rows';
import '../groceries.css';
import './pantry.css';

export const metadata: Metadata = { title: 'Pantry · Beryl' };
// Levels change with every answer and every cook. Never serve a cached page.
export const dynamic = 'force-dynamic';

export default async function PantryPage() {
  const [, pantry] = await Promise.all([requireRole(TAB_ROLES.groceries), loadPantry()]);
  const back = { href: '/groceries', label: 'Groceries' };
  return (
    <Page back={back}>
      {pantry.mode === 'never' ? (
        <Notice role="status">
          <p>
            Stock questions are off, so the review asks nothing and no estimate shows. Change it
            under More, Household.
          </p>
        </Notice>
      ) : (
        <p className="hint">
          Tap a level to set it. Each time you cook something that uses an item, it counts down.
        </p>
      )}
      {pantry.rows.length === 0 ? (
        <p className="hint">Nothing on the shelf yet. Items appear once a recipe uses them.</p>
      ) : (
        <PantryRows rows={pantry.rows} />
      )}
    </Page>
  );
}
