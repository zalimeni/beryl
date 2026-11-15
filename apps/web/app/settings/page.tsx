import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../components/site-header';
import { requireRole } from '../../lib/auth/session';
import './settings.css';

export const metadata: Metadata = { title: 'Settings · Beryl' };

export default async function SettingsPage() {
  // Convenience check. RLS enforces access to the data on each page.
  const member = await requireRole(['admin', 'editor']);

  return (
    <>
      <SiteHeader role={member.role} />
      <main className="page">
        <h1>Settings</h1>
        <ul className="link-list">
          {member.role === 'admin' ? (
            <li>
              <Link href="/settings/members">Members</Link>
              <span className="hint">Invite people and choose what each person can do.</span>
            </li>
          ) : null}
          <li>
            <Link href="/settings/household">Household</Link>
            <span className="hint">
              Household size, cooking and planning days, and how many options to show.
            </span>
          </li>
          <li>
            <Link href="/settings/preferences">Preferences</Link>
            <span className="hint">Standing preferences and notes for this week or next.</span>
          </li>
        </ul>
      </main>
    </>
  );
}
