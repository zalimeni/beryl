import type { Metadata } from 'next';
import { SiteHeader } from '../../components/site-header';
import { Card } from '../../components/ui/card';
import { Page } from '../../components/ui/page';
import { requireRole } from '../../lib/auth/session';
import { TAB_ROLES } from '../../lib/nav/tabs';

export const metadata: Metadata = { title: 'Plan · Beryl' };

export default async function PlanPage() {
  // Convenience check. It uses the same roles that decide who sees the tab.
  const member = await requireRole(TAB_ROLES.plan);
  return (
    <>
      <SiteHeader role={member.role} />
      <Page title="Plan">
        <Card>
          <p>Meal planning is coming. It is not built yet.</p>
          <p className="hint">Nothing here needs your attention in the meantime.</p>
        </Card>
      </Page>
    </>
  );
}
