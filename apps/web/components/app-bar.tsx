import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from './ui/logo';
import './app-bar.css';

/**
 * The aqua app bar. It is the only use of the aqua band. It shows the logo
 * and the name Beryl at the left, and at the right the current page's one
 * primary action. Nothing else goes in it: no page title, no back link, no
 * secondary action, no account or settings icon.
 *
 * On a wide screen the navigation links sit in the bar too. On a phone they
 * are the tab bar fixed to the bottom, so `nav` takes no room in the bar.
 *
 * Pages outside the app shell (sign-in, confirm, no access) use it with no
 * `nav` and no `action`, so the brand looks the same before sign-in.
 */
export function AppBar({ nav, action }: { nav?: ReactNode; action?: ReactNode }) {
  return (
    <header className="app-bar">
      <div className="app-bar-inner">
        <Link href="/" className="app-bar-brand">
          <Logo />
        </Link>
        {nav}
        <div className="app-bar-action">{action}</div>
      </div>
    </header>
  );
}
