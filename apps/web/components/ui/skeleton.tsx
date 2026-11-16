import type { ReactNode } from 'react';
import { Card } from './card';

// Loading skeletons. Each route's `loading.tsx` builds its frame from these,
// so a tap shows the destination at once, with plain blocks where the cards,
// rows, and fields will be. The app bar is not part of a skeleton: it persists
// in the layout. A fixed page title is in the bar, so the frame has no heading
// for it, and its top-right slot is empty while a page loads. They draw nothing from data, and they read no cookies, so Next
// can prefetch them with the tab links.

interface PageSkeletonProps {
  /**
   * Show a placeholder for the page's own `h1`. Use it only where the title
   * comes from data, such as one recipe's name. A fixed title, such as
   * "Recipes", is in the app bar, so the frame draws no heading for it.
   */
  titlePlaceholder?: boolean;
  /** Show a placeholder for the link up to the parent page. */
  back?: boolean;
  children?: ReactNode;
}

/**
 * The frame of a page while it loads: the back link and title placeholders if
 * the page has them, then the body. It is a `main`, like the real page, and it
 * is marked busy. A polite status tells screen readers that the page is
 * loading. It never has an `h1`: the app bar holds a fixed title, and a data
 * title has only a placeholder until it arrives.
 */
export function PageSkeleton({ titlePlaceholder, back, children }: PageSkeletonProps) {
  return (
    <main className="page" aria-busy="true">
      <div className="page-body">
        {back || titlePlaceholder ? (
          <div className="page-heading">
            {back ? <span className="skeleton-block skeleton-back" aria-hidden="true" /> : null}
            {titlePlaceholder ? (
              <span className="skeleton-block skeleton-title" aria-hidden="true" />
            ) : null}
          </div>
        ) : null}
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
 * The recipe search card: the search box, then the four filters. It has the
 * shape of the real card, so the list below does not jump when it arrives.
 */
export function SkeletonFilters() {
  return (
    <Card>
      <div className="skeleton-filters">
        {Array.from({ length: 5 }, (_, index) => (
          <span key={index} className="skeleton-block skeleton-field" />
        ))}
      </div>
    </Card>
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
      {/* The Select button above the list. */}
      <span className="skeleton-block skeleton-action skeleton-toggle" />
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
