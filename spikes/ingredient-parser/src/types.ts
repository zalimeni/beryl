/** A quantity is a single number, a [min, max] range, or null when absent. */
export type Quantity = number | [number, number] | null;

/** The normalized shape every candidate parser must produce. */
export interface Parsed {
  quantity: Quantity;
  /** Canonical unit name (see units.ts), or null for plain counts. */
  unit: string | null;
  /** Bare ingredient name, or null when none was found or the line is a header. */
  item: string | null;
  /** Preparation, size, or serving note. */
  note: string | null;
  /** True when the line is a section header such as "For the sauce:". */
  header: boolean;
}

export interface Fixture {
  id: string;
  raw: string;
  quantity: Quantity;
  unit: string | null;
  item: string | null;
  note: string | null;
  /** The one shape that makes this line interesting. Used to group failures. */
  shape: string;
}

export type ParseFn = (raw: string) => Parsed | Promise<Parsed>;

export const emptyParsed = (): Parsed => ({
  quantity: null,
  unit: null,
  item: null,
  note: null,
  header: false,
});
