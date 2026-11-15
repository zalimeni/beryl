'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentType } from 'react';
import { badgeLabel } from '../lib/attention/plural';
import { activeTab, type Tab, type TabId } from '../lib/nav/tabs';
import { AttentionIcon, GroceriesIcon, MoreIcon, PlanIcon, RecipesIcon } from './ui/icons';

export interface NavItem extends Tab {
  /** A count shown on the tab. Nothing is shown for zero or undefined. */
  badgeCount?: number;
}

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
 * component only to read the current path, so it can mark the current tab.
 * The links work without JavaScript, and the server renders `aria-current`
 * for the first paint.
 */
export function MainNav({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname();
  const current = activeTab(pathname, items);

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
                aria-current={current?.id === item.id ? 'page' : undefined}
              >
                <Icon />
                <span className="tab-label">{item.label}</span>
                {item.badgeCount ? (
                  <span className="nav-badge">
                    {/* The number is for eyes. The hidden words carry it for everyone else. */}
                    <span aria-hidden="true">{item.badgeCount}</span>
                    <span className="visually-hidden">, {badgeLabel(item.badgeCount)}</span>
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
