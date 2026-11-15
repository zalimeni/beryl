import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx } from '../../lib/ui/cx';

export interface BackLink {
  href: string;
  /** Where the link goes, such as "All recipes". The chevron is drawn by CSS. */
  label: string;
}

interface PageHeadingProps {
  /**
   * The page's `h1`, for a page whose title comes from data, such as one
   * recipe's name. Leave it out for a page with a fixed title, such as
   * "Recipes": the app bar holds that title as the page's `h1`
   * (`lib/nav/bar-title.ts`), and a second one would break the rule of one
   * `h1` per page. The sign-in pages, which have no title in the bar, pass it.
   */
  title?: string;
  /**
   * A link up to the parent page, shown first in the page content. Every page
   * that is not a tab has one: a Home Screen app has no browser back button.
   */
  back?: BackLink;
  /**
   * Decoration shown first in the heading block, above the title, such as the
   * logo badge on the sign-in pages. It must carry no heading of its own.
   */
  lead?: ReactNode;
}

/**
 * The start of a page: the back link, if any, then the `h1` when the page
 * has its own. It sits on the ground colour. The aqua band is the app bar
 * only. A page's primary action is not here: it goes in the app bar, through
 * `lib/nav/bar-actions.ts`. With neither a back link nor a title, a page has
 * no heading block at all.
 */
export function PageHeading({ title, back, lead }: PageHeadingProps) {
  if (!title && !back && !lead) return null;
  return (
    <div className="page-heading">
      {lead}
      {back ? (
        <Link href={back.href} className="back-link">
          {back.label}
        </Link>
      ) : null}
      {title ? <h1>{title}</h1> : null}
    </div>
  );
}

interface PageProps extends PageHeadingProps {
  /** A class for styles that belong to one feature. */
  className?: string;
  children: ReactNode;
}

/** The `main` landmark of a page: the back link and title if any, then the body. */
export function Page({ className, children, ...heading }: PageProps) {
  return (
    <main className={cx('page', className)}>
      <div className="page-body">
        <PageHeading {...heading} />
        {children}
      </div>
    </main>
  );
}
