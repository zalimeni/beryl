// GENERATED from packages/core/src/ingredients/units.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/**
 * The unit table. It is plain data: to support a new unit, add one entry to
 * `UNIT_TABLE`. The parser and the flag rule read everything from here.
 */

/**
 * What a unit measures.
 *
 * - `volume`: cups, spoons, liters.
 * - `weight`: ounces, pounds, grams.
 * - `count`: things counted one by one, such as cloves, slices, strips, or fillets.
 * - `other`: containers (can, jar), bunches, and loose amounts (pinch, splash, drizzle).
 */
export type UnitKind = 'volume' | 'weight' | 'count' | 'other';

export interface UnitDefinition {
  /** The canonical unit key stored in the database, for example "tbsp". */
  key: string;
  kind: UnitKind;
  /**
   * Every accepted spelling, singular and plural, abbreviations included.
   * Write them in lowercase without a trailing dot. A spelling may hold
   * spaces, as in "fl oz". The key itself must be listed too.
   */
  aliases: readonly string[];
  /** The unit is a package. A size such as "(14 oz)" sits next to it. */
  container?: boolean;
  /** "A pinch of salt" means one pinch, so the parser fills in the quantity 1. */
  impliesOne?: boolean;
}

export const UNIT_TABLE: readonly UnitDefinition[] = [
  {
    key: 'tsp',
    kind: 'volume',
    aliases: ['tsp', 'tsps', 'tspn', 'teaspoon', 'teaspoons', 'teaspoonful', 'teaspoonfuls'],
  },
  {
    key: 'tbsp',
    kind: 'volume',
    aliases: [
      'tbsp',
      'tbsps',
      'tbs',
      'tbl',
      'tbls',
      'tblsp',
      'tblspn',
      'tbspn',
      'tablespoon',
      'tablespoons',
      'tablespoonful',
      'tablespoonfuls',
    ],
  },
  { key: 'cup', kind: 'volume', aliases: ['cup', 'cups', 'c', 'cupful', 'cupfuls'] },
  {
    key: 'fl oz',
    kind: 'volume',
    aliases: ['fl oz', 'fluid ounce', 'fluid ounces', 'floz'],
  },
  { key: 'pint', kind: 'volume', aliases: ['pint', 'pints', 'pt', 'pts'] },
  { key: 'quart', kind: 'volume', aliases: ['quart', 'quarts', 'qt', 'qts'] },
  { key: 'gallon', kind: 'volume', aliases: ['gallon', 'gallons', 'gal', 'gals'] },
  {
    key: 'ml',
    kind: 'volume',
    aliases: ['ml', 'mls', 'milliliter', 'milliliters', 'millilitre', 'millilitres'],
  },
  {
    key: 'l',
    kind: 'volume',
    aliases: ['l', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres'],
  },
  {
    key: 'dl',
    kind: 'volume',
    aliases: ['dl', 'deciliter', 'deciliters', 'decilitre', 'decilitres'],
  },
  {
    key: 'cl',
    kind: 'volume',
    aliases: ['cl', 'centiliter', 'centiliters', 'centilitre', 'centilitres'],
  },
  {
    key: 'dsp',
    kind: 'volume',
    aliases: ['dsp', 'dsps', 'dessertspoon', 'dessertspoons'],
  },

  { key: 'oz', kind: 'weight', aliases: ['oz', 'ounce', 'ounces'] },
  { key: 'lb', kind: 'weight', aliases: ['lb', 'lbs', 'pound', 'pounds'] },
  { key: 'g', kind: 'weight', aliases: ['g', 'gm', 'gms', 'gr', 'grm', 'grms', 'gram', 'grams'] },
  {
    key: 'kg',
    kind: 'weight',
    aliases: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
  },
  { key: 'mg', kind: 'weight', aliases: ['mg', 'milligram', 'milligrams'] },

  { key: 'clove', kind: 'count', aliases: ['clove', 'cloves'] },
  { key: 'head', kind: 'count', aliases: ['head', 'heads'] },
  { key: 'sprig', kind: 'count', aliases: ['sprig', 'sprigs'] },
  { key: 'stalk', kind: 'count', aliases: ['stalk', 'stalks'] },
  { key: 'rib', kind: 'count', aliases: ['rib', 'ribs'] },
  { key: 'slice', kind: 'count', aliases: ['slice', 'slices'] },
  { key: 'piece', kind: 'count', aliases: ['piece', 'pieces', 'pc', 'pcs', 'nos'] },
  { key: 'stick', kind: 'count', aliases: ['stick', 'sticks'] },
  { key: 'cube', kind: 'count', aliases: ['cube', 'cubes'] },
  { key: 'wedge', kind: 'count', aliases: ['wedge', 'wedges'] },
  { key: 'sheet', kind: 'count', aliases: ['sheet', 'sheets'] },
  { key: 'ear', kind: 'count', aliases: ['ear', 'ears'] },
  { key: 'pat', kind: 'count', aliases: ['pat', 'pats'] },
  { key: 'dozen', kind: 'count', aliases: ['dozen'] },
  { key: 'strip', kind: 'count', aliases: ['strip', 'strips'] },
  { key: 'fillet', kind: 'count', aliases: ['fillet', 'fillets', 'filet', 'filets'] },
  { key: 'bulb', kind: 'count', aliases: ['bulb', 'bulbs'] },
  { key: 'stem', kind: 'count', aliases: ['stem', 'stems'] },
  { key: 'twig', kind: 'count', aliases: ['twig', 'twigs'] },
  { key: 'spear', kind: 'count', aliases: ['spear', 'spears'] },
  { key: 'floret', kind: 'count', aliases: ['floret', 'florets'] },
  { key: 'rasher', kind: 'count', aliases: ['rasher', 'rashers'] },
  { key: 'rack', kind: 'count', aliases: ['rack', 'racks'] },
  { key: 'link', kind: 'count', aliases: ['link', 'links'] },
  { key: 'loaf', kind: 'count', aliases: ['loaf', 'loaves'] },
  { key: 'pod', kind: 'count', aliases: ['pod', 'pods'] },
  { key: 'square', kind: 'count', aliases: ['square', 'squares'] },
  { key: 'bar', kind: 'count', aliases: ['bar', 'bars'] },
  { key: 'drop', kind: 'count', aliases: ['drop', 'drops'] },
  { key: 'chunk', kind: 'count', aliases: ['chunk', 'chunks'] },
  { key: 'slab', kind: 'count', aliases: ['slab', 'slabs'] },
  { key: 'roll', kind: 'count', aliases: ['roll', 'rolls'] },
  { key: 'shot', kind: 'count', aliases: ['shot', 'shots'] },
  { key: 'leaf', kind: 'count', aliases: ['leaf', 'leaves'] },
  { key: 'cob', kind: 'count', aliases: ['cob', 'cobs'] },
  { key: 'ball', kind: 'count', aliases: ['ball', 'balls'] },
  { key: 'thumb', kind: 'count', aliases: ['thumb', 'thumbs'] },
  { key: 'branch', kind: 'count', aliases: ['branch', 'branches'] },

  { key: 'can', kind: 'other', container: true, aliases: ['can', 'cans', 'tin', 'tins'] },
  { key: 'jar', kind: 'other', container: true, aliases: ['jar', 'jars'] },
  {
    key: 'package',
    kind: 'other',
    container: true,
    aliases: ['package', 'packages', 'pkg', 'pkgs', 'pkt', 'pkts', 'pack', 'packs'],
  },
  { key: 'packet', kind: 'other', container: true, aliases: ['packet', 'packets'] },
  { key: 'bag', kind: 'other', container: true, aliases: ['bag', 'bags'] },
  { key: 'bottle', kind: 'other', container: true, aliases: ['bottle', 'bottles'] },
  { key: 'box', kind: 'other', container: true, aliases: ['box', 'boxes'] },
  { key: 'tub', kind: 'other', container: true, aliases: ['tub', 'tubs'] },
  { key: 'sleeve', kind: 'other', container: true, aliases: ['sleeve', 'sleeves'] },
  { key: 'block', kind: 'other', container: true, aliases: ['block', 'blocks'] },
  { key: 'carton', kind: 'other', container: true, aliases: ['carton', 'cartons'] },
  { key: 'pouch', kind: 'other', container: true, aliases: ['pouch', 'pouches'] },
  { key: 'sachet', kind: 'other', container: true, aliases: ['sachet', 'sachets'] },
  { key: 'envelope', kind: 'other', container: true, aliases: ['envelope', 'envelopes'] },
  { key: 'punnet', kind: 'other', container: true, aliases: ['punnet', 'punnets'] },
  { key: 'tube', kind: 'other', container: true, aliases: ['tube', 'tubes'] },
  { key: 'pot', kind: 'other', container: true, aliases: ['pot', 'pots'] },
  { key: 'container', kind: 'other', container: true, aliases: ['container', 'containers'] },
  { key: 'jug', kind: 'other', container: true, aliases: ['jug', 'jugs'] },
  { key: 'tray', kind: 'other', container: true, aliases: ['tray', 'trays'] },
  { key: 'bunch', kind: 'other', aliases: ['bunch', 'bunches', 'bundle', 'bundles'] },
  { key: 'scoop', kind: 'other', aliases: ['scoop', 'scoops'] },
  { key: 'knob', kind: 'other', impliesOne: true, aliases: ['knob', 'knobs'] },
  { key: 'nub', kind: 'other', impliesOne: true, aliases: ['nub', 'nubs'] },
  { key: 'dab', kind: 'other', impliesOne: true, aliases: ['dab', 'dabs'] },
  { key: 'pinch', kind: 'other', impliesOne: true, aliases: ['pinch', 'pinches'] },
  { key: 'dash', kind: 'other', impliesOne: true, aliases: ['dash', 'dashes'] },
  { key: 'handful', kind: 'other', impliesOne: true, aliases: ['handful', 'handfuls'] },
  { key: 'splash', kind: 'other', impliesOne: true, aliases: ['splash', 'splashes'] },
  { key: 'drizzle', kind: 'other', impliesOne: true, aliases: ['drizzle', 'drizzles'] },
  { key: 'squeeze', kind: 'other', impliesOne: true, aliases: ['squeeze', 'squeezes'] },
  { key: 'dollop', kind: 'other', impliesOne: true, aliases: ['dollop', 'dollops'] },
  { key: 'glug', kind: 'other', impliesOne: true, aliases: ['glug', 'glugs'] },
  { key: 'sprinkle', kind: 'other', impliesOne: true, aliases: ['sprinkle', 'sprinkles'] },
  { key: 'smidgen', kind: 'other', impliesOne: true, aliases: ['smidgen', 'smidgens'] },
  { key: 'tad', kind: 'other', impliesOne: true, aliases: ['tad', 'tads'] },
];

/**
 * Words that name a measure we do not support yet. A bare quantity followed
 * by one of these is flagged as an unknown unit instead of being read as
 * part of the item name. Move a word into `UNIT_TABLE` once it is supported.
 */
export const UNSUPPORTED_MEASURE_WORDS: ReadonlySet<string> = new Set([
  'inch',
  'inches',
  'cm',
  'mm',
]);

export interface UnitIndex {
  /** Spelling to canonical key. */
  byAlias: ReadonlyMap<string, UnitDefinition>;
  /** Canonical key to definition. */
  byKey: ReadonlyMap<string, UnitDefinition>;
}

/**
 * Build the lookup tables for a unit table. Throws when two units claim the
 * same spelling, or when a unit does not list its own key, so a bad edit
 * fails loudly in tests instead of silently picking one.
 */
export function buildUnitIndex(table: readonly UnitDefinition[]): UnitIndex {
  const byAlias = new Map<string, UnitDefinition>();
  const byKey = new Map<string, UnitDefinition>();
  for (const unit of table) {
    if (byKey.has(unit.key)) throw new Error(`duplicate unit key ${unit.key}`);
    byKey.set(unit.key, unit);
    if (!unit.aliases.includes(unit.key)) {
      throw new Error(`unit ${unit.key} must list its own key as an alias`);
    }
    for (const alias of unit.aliases) {
      const owner = byAlias.get(alias);
      if (owner && owner !== unit) {
        throw new Error(`alias "${alias}" belongs to both ${owner.key} and ${unit.key}`);
      }
      byAlias.set(alias, unit);
    }
  }
  return { byAlias, byKey };
}

const INDEX = buildUnitIndex(UNIT_TABLE);

/** Lowercase the token, drop trailing dots, and collapse inner dots and spaces. */
function cleanUnitToken(token: string): string {
  return token.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

/** Map any spelling ("Tbsp.", "tablespoons") to its unit key, or null if unknown. */
export function normalizeUnit(token: string | null | undefined): string | null {
  if (!token) return null;
  return INDEX.byAlias.get(cleanUnitToken(token))?.key ?? null;
}

export function getUnit(key: string | null | undefined): UnitDefinition | null {
  return key ? (INDEX.byKey.get(key) ?? null) : null;
}

/** What the unit measures, or null when the key is not in the table. */
export function unitKind(key: string | null | undefined): UnitKind | null {
  return getUnit(key)?.kind ?? null;
}

export const isContainerUnit = (key: string | null | undefined): boolean =>
  getUnit(key)?.container === true;

export const impliesOne = (key: string | null | undefined): boolean =>
  getUnit(key)?.impliesOne === true;
