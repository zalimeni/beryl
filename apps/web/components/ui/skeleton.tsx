import type { ReactNode } from 'react';
import { Card } from './card';

// Loading skeletons. Each route's `loading.tsx` builds its frame from these,
// so a tap shows the destination at once, with its real band and plain blocks
// where the cards, rows, and fields will be. They draw nothing from data, and
// they read no cookies, so Next can prefetch them with the tab links.

interface PageSkeletonProps {
  /**
   * The page title, when it is the same for everyone, such as "Recipes". Leave
   * it out where the title comes from data, such as one recipe's name.
   */
  title?: string;
  /** Show a placeholder for the link up to the parent page. */
  back?: boolean;
  /** Show a placeholder for the one action in the band. */
  action?: boolean;
  children?: ReactNode;
}

/**
 * The frame of a page while it loads: the band, then the body. It is a
 * `main`, like the real page, and it is marked busy. A polite status tells
 * screen readers that the page is loading.
 */
export function PageSkeleton({ title, back, action, children }: PageSkeletonProps) {
  return (
    <main className="page" aria-busy="true">
      <header className="page-header">
        <div className="page-header-inner">
          {back ? <span className="skeleton-block skeleton-back" aria-hidden="true" /> : null}
          <div className="page-header-row">
            {title ? (
              <h1>{title}</h1>
            ) : (
              <span className="skeleton-block skeleton-title" aria-hidden="true" />
            )}
            {action ? <span className="skeleton-block skeleton-action" aria-hidden="true" /> : null}
          </div>
        </div>
      </header>
      <div className="page-body">
        <p role="status" className="visually-hidden">
          Loading
        </p>
        <div aria-hidden="true">{children}</div>
      </div>
    </main>
  );
}

/** A grey bar the height of a line of text. */
export function SkeletonLine({ short = false }: { short?: boolean }) {
  return (
    <span
      className={
        short ? 'skeleton-block skeleton-line skeleton-line-short' : 'skeleton-block skeleton-line'
      }
    />
  );
}

/** A card with a few lines of text in it. */
export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  return (
    <Card>
      {Array.from({ length: lines }, (_, index) => (
        <SkeletonLine key={index} short={index === lines - 1} />
      ))}
    </Card>
  );
}

/** Several cards in a column, with the spacing of the real card list. */
export function SkeletonCards({ count = 3, lines = 2 }: { count?: number; lines?: number }) {
  return (
    <div className="skeleton-stack">
      {Array.from({ length: count }, (_, index) => (
        <SkeletonCard key={index} lines={lines} />
      ))}
    </div>
  );
}

/** One card of rows, such as a settings list or a compact recipe list. */
export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <Card flush>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="skeleton-row">
          <span className="skeleton-block skeleton-line" />
        </div>
      ))}
    </Card>
  );
}

/** Recipe list cards, each with a picture tile. */
export function SkeletonRecipeCards({ count = 4 }: { count?: number }) {
  return (
    <div className="skeleton-stack">
      {Array.from({ length: count }, (_, index) => (
        <Card key={index}>
          <div className="skeleton-row skeleton-recipe">
            <span className="skeleton-block skeleton-swatch" />
            <span className="skeleton-text">
              <SkeletonLine />
              <SkeletonLine short />
            </span>
          </div>
        </Card>
      ))}
    </div>
  );
}

/**
 * A recipe list that matches the density setting. The server does not know it
 * here, so both lists are drawn and CSS shows the one that matches
 * `data-density` on the page. That keeps the frame prefetchable.
 */
export function SkeletonRecipeList() {
  return (
    <>
      <div className="skeleton-roomy">
        <SkeletonRecipeCards />
      </div>
      <div className="skeleton-compact">
        <SkeletonRows count={6} />
      </div>
    </>
  );
}

/** A form: a column of labelled fields, then the buttons. */
export function SkeletonForm({ fields = 4, tall = 0 }: { fields?: number; tall?: number }) {
  return (
    <div className="skeleton-stack">
      {Array.from({ length: fields }, (_, index) => (
        <div key={index}>
          <SkeletonLine short />
          <span className="skeleton-block skeleton-field" />
        </div>
      ))}
      {Array.from({ length: tall }, (_, index) => (
        <div key={`tall-${index}`}>
          <SkeletonLine short />
          <span className="skeleton-block skeleton-field skeleton-field-tall" />
        </div>
      ))}
      <span className="skeleton-block skeleton-action" />
    </div>
  );
}
