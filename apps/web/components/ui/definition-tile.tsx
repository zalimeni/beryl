import type { ReactNode } from 'react';

/** A group of definition tiles. Put `Tile`s inside. */
export function Tiles({ children }: { children: ReactNode }) {
  return <dl className="tiles">{children}</dl>;
}

/** A small label over a large value, such as "Active time" over "15 min". */
export function Tile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="tile">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
