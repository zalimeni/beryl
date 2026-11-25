import type { ReactNode } from 'react';
import { firstLetter, swatchNumber } from '../../lib/ui/swatch';
import { Card } from './card';
import { PickBox, PickTitle, type Pick } from './pick-box';

interface ListCardProps {
  href: string;
  title: string;
  /** One quiet line under the title, such as the times. */
  meta?: ReactNode;
  /** Pills shown under the meta line. */
  pills?: ReactNode;
  /** A quiet note, such as a flag. */
  note?: ReactNode;
  /** A signed address for a small picture. It replaces the letter tile. */
  imageSrc?: string | null;
  /** Make the card selectable. See `Pick`. Leave it out for a plain link card. */
  pick?: Pick;
}

/**
 * The roomy list item: a swatch tile with the first letter of the title,
 * then the title, a meta line, and pills. The whole card is one link. Render
 * it inside a `ul` of class `card-list`. With `pick`, the card also holds a tick
 * box over the tile's corner, and in select mode (`pick.active`) the title is
 * its label and the link pauses. The tile, text, and size do not change.
 */
export function ListCard({ href, title, meta, pills, note, imageSrc, pick }: ListCardProps) {
  return (
    <Card as="li" className="list-card">
      {imageSrc ? (
        // Decorative: the title already says what it is. A plain img: the
        // address is a signed one that changes on every load, so next/image
        // would add an image proxy and a cache that never hits.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageSrc}
          alt=""
          className="swatch swatch-image"
          width={64}
          height={64}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ) : (
        // Decorative: the title already says the same thing.
        <span className={`swatch swatch-${swatchNumber(title)}`} aria-hidden="true">
          {firstLetter(title)}
        </span>
      )}
      {pick ? <PickBox pick={pick} /> : null}
      <div className="list-card-text">
        <h2 className="card-title">
          <PickTitle pick={pick} href={href} className="stretched">
            {title}
          </PickTitle>
        </h2>
        {meta ? <p className="list-card-meta">{meta}</p> : null}
        {pills ? <div className="pill-row">{pills}</div> : null}
        {note ? <p className="flag">{note}</p> : null}
      </div>
    </Card>
  );
}
