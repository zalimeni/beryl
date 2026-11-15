import type { ElementType, ReactNode } from 'react';
import { cx } from '../../lib/ui/cx';

interface CardProps {
  /** The element to render. Use `li` inside a list. */
  as?: ElementType;
  /** Remove the inner padding, for a card that holds list rows. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

/** A surface with an outline, rounded corners, and a flat offset shadow. */
export function Card({ as: Tag = 'div', flush = false, className, children }: CardProps) {
  return <Tag className={cx('card', flush && 'card-flush', className)}>{children}</Tag>;
}
