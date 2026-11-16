import type { ColumnOrigin } from './node-tree';
import type { Relationship } from './model';

export interface ForeignKey {
  readonly name: string;
  /** oid of the referencing table. */
  readonly relation: string;
  readonly columns: readonly { readonly num: number; readonly name: string }[];
  /** oid of the referenced table. */
  readonly referenced: string;
  readonly referencedName: string;
  readonly referencedColumns: readonly { readonly num: number; readonly name: string }[];
  readonly isOneToOne: boolean;
}

export interface ViewColumns {
  readonly oid: string;
  readonly name: string;
  /** View columns in column order, with the base table column each one reads. */
  readonly columns: readonly { readonly num: number; readonly name: string }[];
  readonly origins: ReadonlyMap<number, ColumnOrigin>;
}

interface End {
  readonly relation: string;
  readonly columns: readonly string[];
}

/** Follows view columns that read other views, down to a table column. */
export function resolveOrigins(
  views: readonly ViewColumns[],
): Map<string, Map<number, ColumnOrigin>> {
  const byOid = new Map(views.map((view) => [view.oid, view]));
  const resolve = (origin: ColumnOrigin, depth: number): ColumnOrigin | null => {
    const view = byOid.get(origin.relation);
    if (!view) return origin;
    const next = view.origins.get(origin.column);
    return next && depth < 20 ? resolve(next, depth + 1) : null;
  };
  const out = new Map<string, Map<number, ColumnOrigin>>();
  for (const view of views) {
    const resolved = new Map<number, ColumnOrigin>();
    for (const [num, origin] of view.origins) {
      const base = resolve(origin, 0);
      if (base) resolved.set(num, base);
    }
    out.set(view.oid, resolved);
  }
  return out;
}

/** The views that expose every one of `columns` of table `relation`, with their column names. */
function viewsExposing(
  views: readonly ViewColumns[],
  origins: ReadonlyMap<string, ReadonlyMap<number, ColumnOrigin>>,
  relation: string,
  columns: readonly { readonly num: number }[],
): End[] {
  const ends: End[] = [];
  for (const view of views) {
    const viewOrigins = origins.get(view.oid);
    const names = columns.map(({ num }) => {
      const match = view.columns.find(({ num: viewNum }) => {
        const origin = viewOrigins?.get(viewNum);
        return origin?.relation === relation && origin.column === num;
      });
      return match?.name;
    });
    if (names.every((name): name is string => name !== undefined)) {
      ends.push({ relation: view.name, columns: names });
    }
  }
  return ends;
}

/**
 * The relationships of each table and view, keyed by relation name, as
 * PostgREST infers them: every foreign key, and the same key through each
 * view that exposes the referencing columns, the referenced columns, or both.
 */
export function buildRelationships(
  foreignKeys: readonly ForeignKey[],
  tableNames: ReadonlyMap<string, string>,
  views: readonly ViewColumns[],
): Map<string, Relationship[]> {
  const origins = resolveOrigins(views);
  const out = new Map<string, Relationship[]>();
  for (const key of foreignKeys) {
    const sourceName = tableNames.get(key.relation);
    if (sourceName === undefined) continue;
    const sources: End[] = [
      { relation: sourceName, columns: key.columns.map(({ name }) => name) },
      ...viewsExposing(views, origins, key.relation, key.columns),
    ];
    const targets: End[] = [
      { relation: key.referencedName, columns: key.referencedColumns.map(({ name }) => name) },
      ...viewsExposing(views, origins, key.referenced, key.referencedColumns),
    ];
    for (const source of sources) {
      const list = out.get(source.relation) ?? [];
      for (const target of targets) {
        list.push({
          foreignKeyName: key.name,
          columns: source.columns,
          isOneToOne: key.isOneToOne,
          referencedRelation: target.relation,
          referencedColumns: target.columns,
        });
      }
      out.set(source.relation, list);
    }
  }
  for (const list of out.values()) list.sort(compareRelationships);
  return out;
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function compareRelationships(a: Relationship, b: Relationship): number {
  return (
    compare(a.foreignKeyName, b.foreignKeyName) ||
    compare(a.referencedRelation, b.referencedRelation) ||
    compare(a.columns.join(','), b.columns.join(','))
  );
}
