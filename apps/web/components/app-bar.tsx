import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoMark } from './ui/logo';
import './app-bar.css';

interface AppBarProps {
  /** The page title, from the `@title` slot. */
  title?: ReactNode;
  /** The navigation links. On a phone they are the tab bar, so they take no room here. */
  nav?: ReactNode;
  /** The page's one primary action, from the `@action` slot. */
  action?: ReactNode;
  /**
   * Show the name Beryl as text beside the mark. For pages with no title worth
   * showing in the bar, such as sign-in. The signed-in bar never shows it.
   */
  showName?: boolean;
}

/**
 * The aqua app bar. It is the only use of the aqua band, and it stays at the
 * top while the page scrolls. It shows, in this order:
 *
 * 1. the logo mark, always at the left, linked to home;
 * 2. the page title, which is the page's `h1` when the title is fixed;
 * 3. on a wide screen, the navigation links;
 * 4. the current page's one primary action, at the right, with at most one
 *    secondary action, an icon button, before it.
 *
 * Nothing else goes in it: no back link, no third action, no account or
 * settings icon. The signed-in bar does not repeat the name Beryl as text.
 *
 * Pages outside the app shell (sign-in, confirm, no access) use it with no
 * title, nav, or action, and with `showName`, so the brand looks the same
 * before sign-in. They keep their own `h1` in the page.
 */
export function AppBar({ title, nav, action, showName = false }: AppBarProps) {
  return (
    <header className="app-bar">
      <div className="app-bar-inner">
        <Link href="/" className="app-bar-brand" aria-label="Beryl, home">
          <LogoMark />
          {showName ? <span className="app-bar-name">Beryl</span> : null}
        </Link>
        <div className="app-bar-title-slot">{title}</div>
        {nav}
        <div className="app-bar-action">{action}</div>
      </div>
    </header>
  );
}
