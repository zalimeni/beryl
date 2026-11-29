import type { ReactNode } from 'react';
import '../recipes/recipes.css';
import { GroceryTabs } from './grocery-tabs';

/** The List and Pantry sub tabs sit above the page, so they stay when it changes. */
export default function GroceriesLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <GroceryTabs />
      {children}
    </>
  );
}
