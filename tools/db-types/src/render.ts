import { key } from './introspect';
import type { Column, FunctionDef, Relation, Relationship, SchemaModel } from './model';

const EMPTY = '{ [_ in never]: never }';

export const HEADER = `// GENERATED FILE. Do not edit by hand.
//
// Written by tools/db-types from supabase/migrations, in the shape that
// \`supabase gen types --lang typescript\` produces. After you add a
// migration, run \`pnpm db:types\` and commit the result. \`pnpm test\`
// fails while this file is stale.`;

const JSON_TYPE = `export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];`;

const nullable = (column: Column): string =>
  column.nullable ? `${column.type} | null` : column.type;

function object(entries: readonly string[]): string {
  return entries.length === 0 ? EMPTY : `{\n${entries.join('\n')}\n}`;
}

function rowField(column: Column): string {
  return `${key(column.name)}: ${nullable(column)}`;
}

function insertField(column: Column): string {
  const name = key(column.name);
  if (column.identity === 'always' || column.generated) return `${name}?: never`;
  const optional = column.nullable || column.identity !== null || column.hasDefault;
  return `${name}${optional ? '?' : ''}: ${nullable(column)}`;
}

function updateField(column: Column): string {
  const name = key(column.name);
  if (column.identity === 'always' || column.generated) return `${name}?: never`;
  return `${name}?: ${nullable(column)}`;
}

function viewWriteField(column: Column): string {
  const name = key(column.name);
  return column.updatable ? `${name}?: ${nullable(column)}` : `${name}?: never`;
}

function relationship(rel: Relationship): string {
  return `{
    foreignKeyName: ${JSON.stringify(rel.foreignKeyName)}
    columns: ${JSON.stringify(rel.columns)}
    isOneToOne: ${rel.isOneToOne}
    referencedRelation: ${JSON.stringify(rel.referencedRelation)}
    referencedColumns: ${JSON.stringify(rel.referencedColumns)}
  }`;
}

function relationships(relation: Relation): string {
  return `Relationships: [${relation.relationships.map(relationship).join(', ')}]`;
}

function table(relation: Relation): string {
  return `${key(relation.name)}: {
    Row: ${object(relation.columns.map(rowField))}
    Insert: ${object(relation.columns.map(insertField))}
    Update: ${object(relation.columns.map(updateField))}
    ${relationships(relation)}
  }`;
}

function view(relation: Relation): string {
  const members = [`Row: ${object(relation.columns.map(rowField))}`];
  if (relation.updatable) {
    members.push(`Insert: ${object(relation.columns.map(viewWriteField))}`);
    members.push(`Update: ${object(relation.columns.map(viewWriteField))}`);
  }
  members.push(relationships(relation));
  return `${key(relation.name)}: {\n${members.join('\n')}\n}`;
}

function functionShape(fn: FunctionDef): string {
  const args =
    fn.args.length === 0
      ? 'never'
      : object(fn.args.map((arg) => `${key(arg.name)}${arg.optional ? '?' : ''}: ${arg.type}`));
  return `{ Args: ${args}; Returns: ${fn.returns} }`;
}

function functions(defs: readonly FunctionDef[]): string {
  const groups = new Map<string, FunctionDef[]>();
  for (const fn of defs) groups.set(fn.name, [...(groups.get(fn.name) ?? []), fn]);
  return object(
    [...groups].map(
      ([name, overloads]) => `${key(name)}: ${overloads.map(functionShape).join(' | ')}`,
    ),
  );
}

const HELPERS = `type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals['public'];

export type Tables<
  TableName extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views']),
> = (DefaultSchema['Tables'] & DefaultSchema['Views'])[TableName] extends { Row: infer R }
  ? R
  : never;

export type TablesInsert<TableName extends keyof DefaultSchema['Tables']> =
  DefaultSchema['Tables'][TableName] extends { Insert: infer I } ? I : never;

export type TablesUpdate<TableName extends keyof DefaultSchema['Tables']> =
  DefaultSchema['Tables'][TableName] extends { Update: infer U } ? U : never;

export type Enums<EnumName extends keyof DefaultSchema['Enums']> = DefaultSchema['Enums'][EnumName];

export type CompositeTypes<TypeName extends keyof DefaultSchema['CompositeTypes']> =
  DefaultSchema['CompositeTypes'][TypeName];`;

/** Renders the model as the TypeScript source of database.types.ts, before formatting. */
export function render(model: SchemaModel): string {
  const tables = model.relations.filter((rel) => rel.kind === 'table');
  const views = model.relations.filter((rel) => rel.kind === 'view');
  const enums = model.enums.map(
    (def) => `${key(def.name)}: ${def.values.map((v) => JSON.stringify(v)).join(' | ') || 'never'}`,
  );
  const composites = model.compositeTypes.map(
    (def) =>
      `${key(def.name)}: ${object(def.attributes.map((a) => `${key(a.name)}: ${a.type} | null`))}`,
  );
  const constants = model.enums.map(
    (def) => `${key(def.name)}: [${def.values.map((v) => JSON.stringify(v)).join(', ')}]`,
  );

  return `${HEADER}

${JSON_TYPE}

export type Database = {
  public: {
    Tables: ${object(tables.map(table))}
    Views: ${object(views.map(view))}
    Functions: ${functions(model.functions)}
    Enums: ${object(enums)}
    CompositeTypes: ${object(composites)}
  }
}

${HELPERS}

export const Constants = {
  public: {
    Enums: {
${constants.join(',\n')}
    },
  },
} as const;
`;
}
