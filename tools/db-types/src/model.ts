/** The parts of the `public` schema that the generated types describe. */

export interface Column {
  readonly name: string;
  /** The TypeScript type, without `| null`. */
  readonly type: string;
  readonly nullable: boolean;
  readonly hasDefault: boolean;
  /** `always` for `generated always as identity`, `by-default` for the other kind. */
  readonly identity: 'always' | 'by-default' | null;
  /** A generated (computed) column, which cannot be written. */
  readonly generated: boolean;
  /** Whether a view column can be written. Always true for table columns. */
  readonly updatable: boolean;
}

export interface Relationship {
  readonly foreignKeyName: string;
  readonly columns: readonly string[];
  readonly isOneToOne: boolean;
  readonly referencedRelation: string;
  readonly referencedColumns: readonly string[];
}

export interface Relation {
  readonly name: string;
  readonly kind: 'table' | 'view';
  /** For views: whether the view accepts inserts and updates. */
  readonly updatable: boolean;
  readonly columns: readonly Column[];
  readonly relationships: readonly Relationship[];
}

export interface FunctionArg {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
}

export interface FunctionDef {
  readonly name: string;
  /** Input arguments. Empty for a function with none. */
  readonly args: readonly FunctionArg[];
  readonly returns: string;
  /** The identity arguments, used to order overloads. */
  readonly signature: string;
}

export interface EnumDef {
  readonly name: string;
  readonly values: readonly string[];
}

export interface CompositeTypeDef {
  readonly name: string;
  readonly attributes: readonly { readonly name: string; readonly type: string }[];
}

export interface SchemaModel {
  readonly relations: readonly Relation[];
  readonly functions: readonly FunctionDef[];
  readonly enums: readonly EnumDef[];
  readonly compositeTypes: readonly CompositeTypeDef[];
}
