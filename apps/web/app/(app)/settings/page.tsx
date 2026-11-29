import type { Metadata } from 'next';
import { SignOutButton } from '../../../components/sign-out-button';
import { Card } from '../../../components/ui/card';
import { ListRow } from '../../../components/ui/list-row';
import { Page } from '../../../components/ui/page';
import './settings.css';

export const metadata: Metadata = { title: 'Settings · Beryl' };

interface MoreRow {
  href: string;
  title: string;
  summary: string;
}

interface MoreSection {
  id: string;
  heading: string;
  rows: readonly MoreRow[];
}

/**
 * The More page, in order. It is fixed: it reads no data and does not look up
 * the role, so every row is in the first paint for every signed-in person.
 * Each page behind a row checks its own role (`requireRole`), and row-level
 * security enforces the data.
 */
const MORE_SECTIONS: readonly MoreSection[] = [
  {
    id: 'household',
    heading: 'Household',
    rows: [
      {
        href: '/settings/members',
        title: 'Members',
        summary: 'Add people and choose what each person can do.',
      },
      {
        href: '/settings/household',
        title: 'Household',
        summary: 'Household size, cooking and planning days, and how many options to show.',
      },
      {
        href: '/settings/preferences',
        title: 'Preferences',
        summary: 'Standing preferences and notes for this week or next.',
      },
    ],
  },
  {
    id: 'catalog',
    heading: 'Catalog',
    rows: [
      {
        href: '/settings/ingredients',
        title: 'Ingredients',
        summary: 'Find and delete ingredients that nothing uses.',
      },
      {
        href: '/settings/recipe-pictures',
        title: 'Recipe pictures',
        summary: 'Fetch pictures for older recipes that have a link. Admins only.',
      },
    ],
  },
  {
    id: 'devices',
    heading: 'Devices',
    rows: [
      {
        href: '/settings/devices',
        title: 'Devices',
        summary: 'Issue and revoke tokens for the grocery sync and Share to Beryl Shortcuts.',
      },
    ],
  },
  {
    id: 'app',
    heading: 'App',
    rows: [
      {
        href: '/settings/appearance',
        title: 'Appearance',
        summary: 'Theme and list density on this device.',
      },
      {
        href: '/settings/about',
        title: 'About Beryl',
        summary: 'The version, and who drew the cook.',
      },
      {
        href: '/settings/feedback',
        title: 'Feedback',
        summary: 'Notes sent from the app, and what came of them.',
      },
    ],
  },
  {
    id: 'account',
    heading: 'Account',
    rows: [
      {
        href: '/settings/account',
        title: 'Account',
        summary: 'Change your password.',
      },
    ],
  },
];

export default function SettingsPage() {
  return (
    <Page>
      {MORE_SECTIONS.map((section) => (
        <section key={section.id} aria-labelledby={`more-${section.id}`}>
          <h2 id={`more-${section.id}`}>{section.heading}</h2>
          <Card flush>
            <ul className="row-list">
              {section.rows.map((row) => (
                <ListRow
                  key={row.href}
                  href={row.href}
                  title={row.title}
                  summary={row.summary}
                  wrapSummary
                  chevron
                />
              ))}
            </ul>
          </Card>
          {section.id === 'account' ? (
            <div className="more-sign-out">
              <SignOutButton />
            </div>
          ) : null}
        </section>
      ))}
    </Page>
  );
}
