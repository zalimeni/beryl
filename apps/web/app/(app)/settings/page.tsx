import type { Metadata } from 'next';
import { SignOutButton } from '../../../components/sign-out-button';
import { Card } from '../../../components/ui/card';
import { ListRow } from '../../../components/ui/list-row';
import { Page } from '../../../components/ui/page';
import { ROLE_LABELS } from '../../../lib/auth/access';
import { requireRole } from '../../../lib/auth/session';
import { isDeviceManager } from '../../../lib/groceries/device-purposes';
import { TAB_ROLES } from '../../../lib/nav/tabs';
import { canManageRecipes } from '../../../lib/recipes/access';

export const metadata: Metadata = { title: 'Settings · Beryl' };

export default async function SettingsPage() {
  // This is the More tab, so every role may open it. Each row below is shown
  // only to the roles that can open its page. RLS enforces the data on each.
  const member = await requireRole(TAB_ROLES.more);
  const managesRecipes = canManageRecipes(member.role);

  return (
    <Page>
      <Card flush>
        <ul className="row-list">
          {member.role === 'admin' ? (
            <ListRow
              href="/settings/members"
              title="Members"
              summary="Add people and choose what each person can do."
              wrapSummary
              chevron
            />
          ) : null}
          {isDeviceManager(member.role) ? (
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
        <p>
          {member.displayName ? `Signed in as ${member.displayName}. ` : ''}
          Your role is {ROLE_LABELS[member.role]}.
        </p>
        <SignOutButton />
      </section>
    </Page>
  );
}
