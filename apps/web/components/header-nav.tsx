'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { badgeLabel } from '../lib/attention/plural';
import { currentLink } from '../lib/nav/current';

export interface NavItem {
  href: string;
  label: string;
  /** A count shown beside the label. Nothing is shown for zero or undefined. */
  badgeCount?: number;
}

/**
 * The header links. It is a client component only to read the current path,
 * so it can mark the current page. The links work without JavaScript, and
 * the server already renders `aria-current` for the first paint.
 */
export function HeaderNav({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname();
  const current = currentLink(
    pathname,
    items.map((item) => item.href),
  );

  return (
    <nav aria-label="Main">
      {items.map((item, index) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={current?.index === index ? current.state : undefined}
          className={index === 0 ? 'nav-brand' : undefined}
        >
          {item.label}
          {item.badgeCount ? (
            <span className="nav-badge">
              {/* The number is for eyes. The hidden words carry it for everyone else. */}
              <span aria-hidden="true">{item.badgeCount}</span>
              <span className="visually-hidden">, {badgeLabel(item.badgeCount)}</span>
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}
