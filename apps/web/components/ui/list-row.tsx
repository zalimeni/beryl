import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx } from '../../lib/ui/cx';

interface ListRowProps {
  href: string;
  title: string;
  /** One line under the title. It is cut short with an ellipsis if it is long. */
  summary?: ReactNode;
  /** Let the summary wrap onto more lines instead of cutting it short. */
  wrapSummary?: boolean;
  /** Shown at the end of the row, such as a status pill. */
  trailing?: ReactNode;
  /** Show a chevron, for a row that opens another page. */
  chevron?: boolean;
  /** A quiet note under the summary, such as a flag. */
  note?: ReactNode;
}

/**
 * The compact list item: one row with a title, a one-line summary, and a
 * trailing element, at least 56px tall. The whole row is one link. Render it
 * inside a `ul` of class `row-list`, inside a flush card.
 */
export function ListRow({
  href,
  title,
  summary,
  wrapSummary = false,
  trailing,
  chevron = false,
  note,
}: ListRowProps) {
  return (
    <li className="list-row">
      <div className="list-row-text">
        <Link href={href} className="stretched list-row-title">
          {title}
        </Link>
        {summary ? (
          <p className={cx('list-row-summary', wrapSummary && 'list-row-summary-wrap')}>
            {summary}
          </p>
        ) : null}
        {note ? <p className="flag">{note}</p> : null}
      </div>
      {trailing}
      {chevron ? <span className="chevron" aria-hidden="true" /> : null}
    </li>
  );
}
