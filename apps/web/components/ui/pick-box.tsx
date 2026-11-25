import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Select mode for a list item. The tick box and the title's label are in the
 * list's markup in both modes, so entering select mode changes attributes and
 * not the list: rows keep their place, size, and pictures, and a CSS
 * transition can bring the tick box in.
 */
export interface Pick {
  /** The checkbox's field name. */
  name: string;
  /** The value sent when the box is ticked, such as a recipe id. It also names the box. */
  value: string;
  /** True in select mode. Off, the box is disabled, takes no room, and is hidden. */
  active: boolean;
}

const pickId = (pick: Pick) => `pick-${pick.value}`;

/**
 * The tick box. Off, it is disabled and `.pick` hides it, so it is out of the
 * tab order, the accessibility tree, and the form data. The row's own CSS
 * decides where it sits.
 */
export function PickBox({ pick }: { pick: Pick }) {
  return (
    <span className="pick">
      <input
        type="checkbox"
        id={pickId(pick)}
        name={pick.name}
        value={pick.value}
        disabled={!pick.active}
        tabIndex={pick.active ? undefined : -1}
      />
    </span>
  );
}

interface PickTitleProps {
  /** Null for a row that cannot be selected: it is always a link. */
  pick: Pick | null | undefined;
  href: string;
  className: string;
  children: ReactNode;
}

/**
 * The item's title. It is the link to the item, and in select mode it is the
 * tick box's label instead, so a tap anywhere on the stretched title ticks it
 * and the link pauses. The class, and so the size, is the same either way.
 */
export function PickTitle({ pick, href, className, children }: PickTitleProps) {
  if (pick?.active) {
    return (
      <label htmlFor={pickId(pick)} className={className}>
        {children}
      </label>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
