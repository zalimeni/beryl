'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ComponentType, type ReactNode } from 'react';
import { startsNavigation } from '../lib/nav/press';
import { activeTab, type Tab, type TabId } from '../lib/nav/tabs';
import { AttentionIcon, GroceriesIcon, MoreIcon, PlanIcon, RecipesIcon } from './ui/icons';

/** Extra content inside a tab, such as the count. Each is a server-rendered node. */
export type TabBadges = Partial<Record<TabId, ReactNode>>;

const ICONS: Readonly<Record<TabId, ComponentType>> = {
  plan: PlanIcon,
  recipes: RecipesIcon,
  groceries: GroceriesIcon,
  attention: AttentionIcon,
  more: MoreIcon,
};

/**
 * The main navigation. On a phone it is the tab bar fixed to the bottom of
 * the screen. On a wide screen the same links form a top bar. It is a client
 * component to read the current path and to answer a press at once.
 *
 * A press marks the tab as current and pending before the new page arrives,
 * so the bar answers the tap even when the page is slow. The mark lasts
 * until the path changes. After that the path decides, as it does for a
 * first load. The links work without JavaScript, and the server renders
 * `aria-current` for the first paint.
 *
 * Tab links use the default prefetch. For these dynamic pages that fetches
 * the loading state, not the data, so a press shows the new frame at once
 * and costs nothing in queries.
 */
export function MainNav({ items, badges = {} }: { items: readonly Tab[]; badges?: TabBadges }) {
  const pathname = usePathname();
  const [pending, setPending] = useState<TabId | null>(null);
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    // The new page has arrived, so the path decides again.
    setSeenPath(pathname);
    setPending(null);
  }
  const currentId = pending ?? activeTab(pathname, items)?.id ?? null;

  return (
    <nav aria-label="Main" className="main-nav">
      <ul className="tabs">
        {items.map((item) => {
          const Icon = ICONS[item.id];
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                className="tab"
                aria-current={currentId === item.id ? 'page' : undefined}
                data-pending={pending === item.id ? '' : undefined}
                onClick={(event) => {
                  if (startsNavigation(event, item.href, pathname)) setPending(item.id);
                }}
              >
                <Icon />
                <span className="tab-label">{item.label}</span>
                {badges[item.id]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
