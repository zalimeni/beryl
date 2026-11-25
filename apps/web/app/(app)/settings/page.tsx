import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SignOutButton } from '../../../components/sign-out-button';
import { Card } from '../../../components/ui/card';
import { ListRow } from '../../../components/ui/list-row';
import { Page } from '../../../components/ui/page';
import { SkeletonLine, SkeletonRows } from '../../../components/ui/skeleton';
import { ROLE_LABELS } from '../../../lib/auth/access';
import { requireRole } from '../../../lib/auth/session';
import { isDeviceManager } from '../../../lib/groceries/device-purposes';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { canManageRecipes } from '../../../lib/recipes/access';

export const metadata: Metadata = { title: 'Settings · Beryl' };

/**
 * The More tab. The page itself reads no data, so its frame, the rows every
 * member has, and Sign out are in the first paint. Only what depends on the
 * member's role streams in, each part behind its own `Suspense` with a
 * placeholder of the same shape: the rows only some roles can open, and the
 * line that names the role. The role-gated rows come last, so nothing that
 * has already drawn moves when they arrive.
 */
export default function SettingsPage() {
  return (
    <Page>
      <Card flush>
        <ul className="row-list">
          <ListRow
            href="/settings/appearance"
            title="Appearance"
            summary="Theme and list density on this device."
            wrapSummary
            chevron
          />
          <ListRow
            href="/settings/about"
            title="About Beryl"
            summary="The version, and who drew the cook."
            wrapSummary
            chevron
          />
          <ListRow
            href="/settings/account"
            title="Account"
            summary="Change your password."
            wrapSummary
            chevron
          />
        </ul>
      </Card>

      <section aria-labelledby="session-heading">
        <h2 id="session-heading">Your session</h2>
        <Suspense fallback={<SkeletonLine />}>
          <SessionNote />
        </Suspense>
        <SignOutButton />
      </section>

      <Suspense fallback={<RoleRowsPlaceholder />}>
        <RoleRows />
      </Suspense>
    </Page>
  );
}

/** Who is signed in and with what role. Every role may open More. */
async function SessionNote() {
  const member = await requireRole(TAB_ROLES.more);
  return (
    <p>
      {member.displayName ? `Signed in as ${member.displayName}. ` : ''}
      Your role is {ROLE_LABELS[member.role]}.
    </p>
  );
}

/**
 * The rows only some roles can open. Each is shown to the roles that can open
 * its page, and row-level security enforces the data on each. A role with
 * none of them gets no card.
 */
async function RoleRows() {
  const member = await requireRole(TAB_ROLES.more);
  const managesRecipes = canManageRecipes(member.role);
  const isAdmin = member.role === 'admin';
  const managesDevices = isDeviceManager(member.role);
  if (!isAdmin && !managesDevices && !managesRecipes) return null;

  return (
    <Card flush>
      <ul className="row-list" aria-label="Household settings">
        {isAdmin ? (
          <ListRow
            href="/settings/members"
            title="Members"
            summary="Add people and choose what each person can do."
            wrapSummary
            chevron
          />
        ) : null}
        {managesDevices ? (
          <ListRow
            href="/settings/devices"
            title="Devices"
            summary="Issue and revoke tokens for the grocery sync and Share to Beryl Shortcuts."
            wrapSummary
            chevron
          />
        ) : null}
        {managesRecipes ? (
          <>
            <ListRow
              href="/settings/household"
              title="Household"
              summary="Household size, cooking and planning days, and how many options to show."
              wrapSummary
              chevron
            />
            <ListRow
              href="/settings/preferences"
              title="Preferences"
              summary="Standing preferences and notes for this week or next."
              wrapSummary
              chevron
            />
          </>
        ) : null}
      </ul>
    </Card>
  );
}

/** Two rows' worth of space, hidden from assistive technology. */
function RoleRowsPlaceholder() {
  return (
    <div aria-hidden="true">
      <SkeletonRows count={2} />
    </div>
  );
}
