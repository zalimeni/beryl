import type {
  Column,
  CompositeTypeDef,
  EnumDef,
  FunctionArg,
  FunctionDef,
  Relation,
  SchemaModel,
} from './model';
import { viewColumnOrigins } from './node-tree';
import { typeMapper, type PgType } from './pg-types';
import { buildRelationships, type ForeignKey, type ViewColumns } from './relationships';

/** The one method of a PGlite (or other) client that introspection needs. */
export interface Queryable {
  query<T>(sql: string): Promise<{ rows: T[] }>;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byName = <T extends { readonly name: string }>(a: T, b: T): number => compare(a.name, b.name);

interface TypeRow {
  oid: string;
  name: string;
  schema: string;
  kind: string;
  element: string;
  base: string;
  relation_kind: string | null;
  is_array: boolean;
  not_null: boolean;
  labels: string[] | null;
}

async function loadTypes(db: Queryable): Promise<{ types: PgType[]; notNull: Set<string> }> {
  const { rows } = await db.query<TypeRow>(`
    select t.oid::text as oid, t.typname as name, n.nspname as schema,
      t.typtype::text as kind, t.typelem::text as element, t.typbasetype::text as base,
      c.relkind::text as relation_kind,
      (t.typcategory = 'A' and t.typelem <> 0) as is_array,
      t.typnotnull as not_null,
      (select array_agg(e.enumlabel::text order by e.enumsortorder)
         from pg_enum e where e.enumtypid = t.oid) as labels
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    left join pg_class c on c.oid = t.typrelid`);
  const types = rows.map((row) => ({
    oid: row.oid,
    name: row.name,
    schema: row.schema,
    kind: row.kind,
    element: row.element,
    base: row.base,
    relationKind: row.relation_kind ?? '',
    isArray: row.is_array,
    labels: row.labels ?? [],
  }));
  const notNull = new Set(rows.filter((row) => row.kind === 'd' && row.not_null).map((r) => r.oid));
  return { types, notNull };
}

function enumsOf(types: readonly PgType[]): EnumDef[] {
  return types
    .filter((type) => type.schema === 'public' && type.kind === 'e')
    .map((type) => ({ name: type.name, values: type.labels }))
    .sort(byName);
}

interface RelationRow {
  oid: string;
  name: string;
  kind: string;
  updatable: boolean;
}

interface ColumnRow {
  relation: string;
  num: number;
  name: string;
  type: string;
  not_null: boolean;
  has_default: boolean;
  identity: string;
  generated: string;
  updatable: boolean;
}

async function loadRelations(
  db: Queryable,
): Promise<{ relations: RelationRow[]; columns: ColumnRow[] }> {
  const relations = await db.query<RelationRow>(`
    select c.oid::text as oid, c.relname as name, c.relkind::text as kind,
      (pg_relation_is_updatable(c.oid, false) & 20) = 20 as updatable
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm') and not c.relispartition`);
  const columns = await db.query<ColumnRow>(`
    select a.attrelid::text as relation, a.attnum::int as num, a.attname as name,
      a.atttypid::text as type, a.attnotnull as not_null, a.atthasdef as has_default,
      a.attidentity::text as identity, a.attgenerated::text as generated,
      pg_column_is_updatable(a.attrelid, a.attnum, false) as updatable
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
      and a.attnum > 0 and not a.attisdropped
    order by a.attrelid, a.attnum`);
  return { relations: relations.rows, columns: columns.rows };
}

interface ForeignKeyRow {
  name: string;
  relation: string;
  referenced: string;
  referenced_name: string;
  columns: number[];
  column_names: string[];
  referenced_columns: number[];
  referenced_column_names: string[];
  one_to_one: boolean;
}

async function loadForeignKeys(db: Queryable): Promise<ForeignKey[]> {
  const { rows } = await db.query<ForeignKeyRow>(`
    select con.conname as name, con.conrelid::text as relation,
      con.confrelid::text as referenced, rc.relname as referenced_name,
      con.conkey::int[] as columns,
      array(select a.attname::text from unnest(con.conkey) with ordinality k(num, i)
        join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.num
        order by k.i) as column_names,
      con.confkey::int[] as referenced_columns,
      array(select a.attname::text from unnest(con.confkey) with ordinality k(num, i)
        join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.num
        order by k.i) as referenced_column_names,
      exists (
        select 1 from pg_constraint u
        where u.conrelid = con.conrelid and u.contype in ('p', 'u')
          and u.conkey @> con.conkey and u.conkey <@ con.conkey
      ) as one_to_one
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_class rc on rc.oid = con.confrelid
    where con.contype = 'f' and n.nspname = 'public'`);
  return rows.map((row) => ({
    name: row.name,
    relation: row.relation,
    referenced: row.referenced,
    referencedName: row.referenced_name,
    columns: row.columns.map((num, i) => ({ num, name: row.column_names[i]! })),
    referencedColumns: row.referenced_columns.map((num, i) => ({
      num,
      name: row.referenced_column_names[i]!,
    })),
    isOneToOne: row.one_to_one,
  }));
}

async function loadViewRules(db: Queryable): Promise<Map<string, string>> {
  const { rows } = await db.query<{ relation: string; action: string }>(`
    select r.ev_class::text as relation, r.ev_action::text as action
    from pg_rewrite r
    join pg_class c on c.oid = r.ev_class
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('v', 'm') and r.rulename = '_RETURN'`);
  return new Map(rows.map((row) => [row.relation, row.action]));
}

function toColumn(
  row: ColumnRow,
  isView: boolean,
  mapType: (oid: string) => string,
  notNullDomains: ReadonlySet<string>,
): Column {
  return {
    name: row.name,
    type: mapType(row.type),
    nullable: isView || !(row.not_null || notNullDomains.has(row.type)),
    hasDefault: row.has_default,
    identity: row.identity === 'a' ? 'always' : row.identity === 'd' ? 'by-default' : null,
    generated: row.generated !== '',
    updatable: row.updatable,
  };
}

interface FunctionRow {
  name: string;
  return_type: string;
  returns_set: boolean;
  default_count: number;
  arg_types: string[];
  arg_modes: string[] | null;
  arg_names: string[] | null;
  signature: string;
}

const INPUT_MODES = new Set(['i', 'b', 'v']);
const UNNAMED_SINGLE_ARG_TYPES = new Set(['json', 'jsonb', 'text', 'xml', 'bytea']);

function toFunction(
  row: FunctionRow,
  mapType: (oid: string) => string,
  typeName: (oid: string) => string,
): FunctionDef | null {
  const args = row.arg_types.map((type, i) => ({
    type,
    mode: row.arg_modes?.[i] ?? 'i',
    name: row.arg_names?.[i] ?? '',
  }));
  const inputs = args.filter((arg) => INPUT_MODES.has(arg.mode));
  const unnamed = inputs.filter((arg) => arg.name === '');
  if (unnamed.length > 0) {
    const single = inputs.length === 1 && UNNAMED_SINGLE_ARG_TYPES.has(typeName(inputs[0]!.type));
    if (!single) return null;
  }
  const firstDefault = inputs.length - row.default_count;
  const fnArgs: FunctionArg[] = inputs
    .map((arg, i) => ({ name: arg.name, type: mapType(arg.type), optional: i >= firstDefault }))
    .sort(byName);

  const outputs = args.filter((arg) => arg.mode === 't' || arg.mode === 'o' || arg.mode === 'b');
  let returns: string;
  if (outputs.length > 0 && typeName(row.return_type) === 'record') {
    const fields = [...outputs]
      .sort(byName)
      .map((arg) => `${key(arg.name)}: ${mapType(arg.type)}`)
      .join('; ');
    returns = `{ ${fields} }`;
  } else {
    returns = mapType(row.return_type);
  }
  if (row.returns_set) returns = /^[\w.[\]"']+$/.test(returns) ? `${returns}[]` : `(${returns})[]`;
  return { name: row.name, args: fnArgs, returns, signature: row.signature };
}

async function loadFunctions(
  db: Queryable,
  mapType: (oid: string) => string,
  typeName: (oid: string) => string,
): Promise<FunctionDef[]> {
  const { rows } = await db.query<FunctionRow>(`
    select p.proname as name, p.prorettype::text as return_type, p.proretset as returns_set,
      p.pronargdefaults::int as default_count,
      coalesce(p.proallargtypes::oid[], p.proargtypes::oid[])::text[] as arg_types,
      p.proargmodes::text[] as arg_modes, p.proargnames as arg_names,
      pg_get_function_identity_arguments(p.oid) as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)`);
  return rows
    .map((row) => toFunction(row, mapType, typeName))
    .filter((fn): fn is FunctionDef => fn !== null)
    .sort((a, b) => byName(a, b) || compare(a.signature, b.signature));
}

async function loadCompositeTypes(
  db: Queryable,
  mapType: (oid: string) => string,
): Promise<CompositeTypeDef[]> {
  const { rows } = await db.query<{ type: string; name: string; attr: string; attr_type: string }>(`
    select t.typname as type, a.attname as name, a.attname as attr, a.atttypid::text as attr_type
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    join pg_class c on c.oid = t.typrelid
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where n.nspname = 'public' and c.relkind = 'c'
    order by t.typname, a.attnum`);
  const out = new Map<string, { name: string; type: string }[]>();
  for (const row of rows) {
    const list = out.get(row.type) ?? [];
    list.push({ name: row.attr, type: mapType(row.attr_type) });
    out.set(row.type, list);
  }
  return [...out]
    .map(([name, attributes]) => ({ name, attributes: attributes.sort(byName) }))
    .sort(byName);
}

/** Writes a property key, quoting it when it is not a plain identifier. */
export function key(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/** Reads the `public` schema of a migrated database into a model. */
export async function introspect(db: Queryable): Promise<SchemaModel> {
  const { types, notNull } = await loadTypes(db);
  const mapType = typeMapper(types);
  const names = new Map(types.map((type) => [type.oid, type.name]));
  const typeName = (oid: string): string => names.get(oid) ?? '';

  const { relations, columns } = await loadRelations(db);
  const isView = (kind: string): boolean => kind === 'v' || kind === 'm';
  const rules = await loadViewRules(db);
  const views: ViewColumns[] = relations
    .filter((rel) => isView(rel.kind))
    .map((rel) => ({
      oid: rel.oid,
      name: rel.name,
      columns: columns.filter((col) => col.relation === rel.oid),
      origins: viewColumnOrigins(rules.get(rel.oid) ?? '({QUERY})'),
    }));
  const tableNames = new Map(
    relations.filter((rel) => !isView(rel.kind)).map((r) => [r.oid, r.name]),
  );
  const relationships = buildRelationships(await loadForeignKeys(db), tableNames, views);

  const model: Relation[] = relations
    .map((rel) => ({
      name: rel.name,
      kind: isView(rel.kind) ? ('view' as const) : ('table' as const),
      updatable: rel.updatable,
      columns: columns
        .filter((col) => col.relation === rel.oid)
        .map((col) => toColumn(col, isView(rel.kind), mapType, notNull))
        .sort(byName),
      relationships: relationships.get(rel.name) ?? [],
    }))
    .sort(byName);

  return {
    relations: model,
    functions: await loadFunctions(db, mapType, typeName),
    enums: enumsOf(types),
    compositeTypes: await loadCompositeTypes(db, mapType),
  };
}
