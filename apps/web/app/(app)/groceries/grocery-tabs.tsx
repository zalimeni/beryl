'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from '../../../lib/ui/cx';

/** The two sub tabs of Groceries, each with its own address. */
export const GROCERY_TABS = [
  { href: '/groceries', label: 'List' },
  { href: '/groceries/pantry', label: 'Pantry' },
] as const;

/**
 * The sub tabs at the top of the Groceries pages. They look and work like
 * the Recipes sub tabs (`recipes/recipe-tabs.tsx`): plain links, each with its
 * own address. They show only on the two pages they name, so the review page
 * keeps its own back link. The layout cannot know the path, so this reads it.
 */
export function GroceryTabs() {
  const pathname = usePathname().replace(/\/+$/, '') || '/';
  const shown = GROCERY_TABS.some((tab) => tab.href === pathname);
  if (!shown) return null;
  return (
    <div className="page-body">
      <nav aria-label="Grocery sections" className="recipe-tabs">
        <ul>
          {GROCERY_TABS.map((tab) => (
            <li key={tab.href}>
              <Link
                href={tab.href}
                className={cx('recipe-tab', pathname === tab.href && 'recipe-tab-current')}
                aria-current={pathname === tab.href ? 'page' : undefined}
              >
                {tab.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
