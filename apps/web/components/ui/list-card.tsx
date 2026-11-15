import Link from 'next/link';
import type { ReactNode } from 'react';
import { firstLetter, swatchNumber } from '../../lib/ui/swatch';
import { Card } from './card';

interface ListCardProps {
  href: string;
  title: string;
  /** One quiet line under the title, such as the times. */
  meta?: ReactNode;
  /** Pills shown under the meta line. */
  pills?: ReactNode;
  /** A quiet note, such as a flag. */
  note?: ReactNode;
}

/**
 * The roomy list item: a swatch tile with the first letter of the title,
 * then the title, a meta line, and pills. The whole card is one link. Render
 * it inside a `ul` of class `card-list`.
 */
export function ListCard({ href, title, meta, pills, note }: ListCardProps) {
  return (
    <Card as="li" className="list-card">
      {/* Decorative: the title already says the same thing. */}
      <span className={`swatch swatch-${swatchNumber(title)}`} aria-hidden="true">
        {firstLetter(title)}
      </span>
      <div className="list-card-text">
        <h2 className="card-title">
          <Link href={href} className="stretched">
            {title}
          </Link>
        </h2>
        {meta ? <p className="list-card-meta">{meta}</p> : null}
        {pills ? <div className="pill-row">{pills}</div> : null}
        {note ? <p className="flag">{note}</p> : null}
      </div>
    </Card>
  );
}
