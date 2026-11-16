/** Maps Postgres types to the TypeScript types `supabase gen types` uses. */

export interface PgType {
  readonly oid: string;
  readonly name: string;
  readonly schema: string;
  /** `pg_type.typtype`: b base, c composite, d domain, e enum, p pseudo, r range. */
  readonly kind: string;
  /** The element type of an array type, or `0`. */
  readonly element: string;
  /** The base type of a domain, or `0`. */
  readonly base: string;
  /** For a composite type, the kind of its relation (`r`, `v`, `c`, ...), else empty. */
  readonly relationKind: string;
  readonly isArray: boolean;
  /** For an enum outside `public`: its labels, so it can be written inline. */
  readonly labels: readonly string[];
}

const SCHEMA = 'public';

const NUMBER = new Set(['int2', 'int4', 'int8', 'float4', 'float8', 'numeric']);
const STRING = new Set([
  'bytea',
  'bpchar',
  'varchar',
  'date',
  'text',
  'citext',
  'time',
  'timetz',
  'timestamp',
  'timestamptz',
  'uuid',
  'vector',
]);

const ref = (...path: string[]): string =>
  `Database${path.map((part) => `[${JSON.stringify(part)}]`).join('')}`;

function baseType(name: string): string {
  if (name === 'bool') return 'boolean';
  if (NUMBER.has(name)) return 'number';
  if (STRING.has(name)) return 'string';
  if (name === 'json' || name === 'jsonb') return 'Json';
  if (name === 'void') return 'undefined';
  if (name === 'record') return 'Record<string, unknown>';
  return 'unknown';
}

function compositeType(type: PgType): string {
  if (type.schema !== SCHEMA) return 'unknown';
  if (type.relationKind === 'r' || type.relationKind === 'p') {
    return ref(SCHEMA, 'Tables', type.name, 'Row');
  }
  if (type.relationKind === 'v' || type.relationKind === 'm') {
    return ref(SCHEMA, 'Views', type.name, 'Row');
  }
  return ref(SCHEMA, 'CompositeTypes', type.name);
}

/** Returns a function that gives the TypeScript type for a type oid. */
export function typeMapper(types: readonly PgType[]): (oid: string) => string {
  const byOid = new Map(types.map((type) => [type.oid, type]));
  const map = (oid: string, depth = 0): string => {
    const type = byOid.get(oid);
    if (!type || depth > 10) return 'unknown';
    if (type.isArray) {
      const element = map(type.element, depth + 1);
      return /^[\w.[\]"']+$/.test(element) ? `${element}[]` : `(${element})[]`;
    }
    switch (type.kind) {
      case 'd':
        return map(type.base, depth + 1);
      case 'e':
        return type.schema === SCHEMA
          ? ref(SCHEMA, 'Enums', type.name)
          : type.labels.map((label) => JSON.stringify(label)).join(' | ') || 'string';
      case 'c':
        return compositeType(type);
      default:
        return baseType(type.name);
    }
  };
  return (oid) => map(oid);
}
