import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx } from '../../../lib/ui/cx';

/** The two sub tabs of the Recipes page, each with its own address. */
export const RECIPE_TABS = [
  { id: 'recipes', href: '/recipes', label: 'Recipes' },
  { id: 'to-fix', href: '/recipes/to-fix', label: 'To fix' },
] as const;

export type RecipeTabId = (typeof RECIPE_TABS)[number]['id'];

interface RecipeTabsProps {
  /** The tab for the page showing. */
  current: RecipeTabId;
  /** The open count for the To fix tab, such as `<ToFixCount />` behind `Suspense`. */
  count?: ReactNode;
}

/**
 * The sub tabs at the top of the Recipes pages: all recipes, and the To fix
 * list. They are plain links, so each tab has its own address and the back
 * button works. The current one has `aria-current="page"`. It draws no data
 * itself: the count comes in as a node, so a slow count never holds the tabs.
 */
export function RecipeTabs({ current, count }: RecipeTabsProps) {
  return (
    <nav aria-label="Recipe sections" className="recipe-tabs">
      <ul>
        {RECIPE_TABS.map((tab) => (
          <li key={tab.id}>
            <Link
              href={tab.href}
              className={cx('recipe-tab', current === tab.id && 'recipe-tab-current')}
              aria-current={current === tab.id ? 'page' : undefined}
            >
              {tab.label}
              {tab.id === 'to-fix' ? count : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
