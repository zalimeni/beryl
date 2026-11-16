import type { Metadata } from 'next';
import { Card } from '../../../components/ui/card';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { VOICE } from '../../../lib/voice/phrases';

export const metadata: Metadata = { title: 'Plan · Beryl' };

export default async function PlanPage() {
  // Convenience check. It uses the same roles that decide who sees the tab.
  await requireRole(TAB_ROLES.plan);
  return (
    <Page>
      <Card>
        <p>Meal planning is on its way. It is not built yet.</p>
        <p className="hint">{VOICE.noRush} Nothing here needs your attention in the meantime.</p>
      </Card>
    </Page>
  );
}
