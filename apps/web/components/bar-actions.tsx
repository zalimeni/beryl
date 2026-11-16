import Link from 'next/link';
import type { ComponentType } from 'react';
import type { BarAction, BarActionIcon } from '../lib/nav/bar-actions';
import { ImportIcon } from './ui/icons';

const ICONS: Readonly<Record<BarActionIcon, ComponentType>> = {
  import: ImportIcon,
};

/**
 * The actions of the app bar, as links: the secondary action first, if the
 * page has one, then the primary action at the far right.
 *
 * The secondary action is a compact button with a picture. Its label is
 * always in the markup, so it is the link's accessible name. CSS hides the
 * label from sight, because the bar has room for the picture only. The same
 * words are the link's tooltip for a pointer. The picture is decorative.
 */
export function BarActions({ action }: { action: BarAction | null }) {
  if (!action) return null;
  const second = action.secondary;
  const Icon = second ? ICONS[second.icon] : null;
  return (
    <>
      {second && Icon ? (
        <Link
          href={second.href}
          className="btn btn-secondary btn-bar btn-bar-secondary"
          title={second.label}
        >
          <Icon />
          <span className="btn-bar-label">{second.label}</span>
        </Link>
      ) : null}
      <Link href={action.href} className="btn btn-primary btn-bar">
        {action.label}
      </Link>
    </>
  );
}
