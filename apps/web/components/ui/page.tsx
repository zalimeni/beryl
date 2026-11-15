import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx } from '../../lib/ui/cx';

export interface BackLink {
  href: string;
  /** Where the link goes, such as "All recipes". The chevron is drawn by CSS. */
  label: string;
}

interface PageHeadingProps {
  title: string;
  /**
   * A link up to the parent page, shown above the title. Every page that is
   * not a tab has one: a Home Screen app has no browser back button.
   */
  back?: BackLink;
}

/**
 * The start of a page: the back link, if any, then the one `h1`, on the
 * ground colour. The aqua band is the app bar only, so the title is never in
 * it. A page's primary action is not here either: it goes in the app bar,
 * through `lib/nav/bar-actions.ts`.
 */
export function PageHeading({ title, back }: PageHeadingProps) {
  return (
    <div className="page-heading">
      {back ? (
        <Link href={back.href} className="back-link">
          {back.label}
        </Link>
      ) : null}
      <h1>{title}</h1>
    </div>
  );
}

interface PageProps extends PageHeadingProps {
  /** A class for styles that belong to one feature. */
  className?: string;
  children: ReactNode;
}

/** The `main` landmark of a page: the heading, then the body. */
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
