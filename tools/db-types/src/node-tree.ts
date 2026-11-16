/**
 * A small reader for the text form of a Postgres `pg_node_tree`, such as
 * `pg_rewrite.ev_action::text`. It reads only what the generator needs:
 * the top-level target list of a view's query, to find which table column
 * each view column comes from.
 */

export type NodeValue = NodeObject | NodeValue[] | string | null;

export interface NodeObject {
  readonly node: string;
  readonly fields: Readonly<Record<string, NodeValue>>;
}

const SPECIAL = new Set(['{', '}', '(', ')']);

function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i++;
    } else if (SPECIAL.has(ch)) {
      tokens.push(ch);
      i++;
    } else if (ch === '"') {
      let out = '';
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++;
        out += text[i] ?? '';
        i++;
      }
      i++;
      tokens.push(`"${out}`);
    } else {
      let out = '';
      while (i < text.length && !/\s/.test(text[i]!) && !SPECIAL.has(text[i]!)) {
        if (text[i] === '\\') i++;
        out += text[i] ?? '';
        i++;
      }
      tokens.push(out);
    }
  }
  return tokens;
}

/** Strips the marker that tokenize puts before quoted strings. */
function atom(token: string): string | null {
  if (token === '<>') return null;
  return token.startsWith('"') ? token.slice(1) : token;
}

function isField(token: string | undefined): boolean {
  return token !== undefined && token.startsWith(':') && token.length > 1;
}

class Reader {
  private pos = 0;
  constructor(private readonly tokens: string[]) {}

  private next(): string {
    const token = this.tokens[this.pos++];
    if (token === undefined) throw new Error('node tree ended early');
    return token;
  }

  private peek(): string | undefined {
    return this.tokens[this.pos];
  }

  value(): NodeValue {
    const token = this.next();
    if (token === '{') return this.object();
    if (token === '(') return this.list();
    return atom(token);
  }

  private object(): NodeObject {
    const node = this.next();
    const fields: Record<string, NodeValue> = {};
    while (this.peek() !== '}') {
      const name = this.next();
      if (!isField(name)) throw new Error(`expected a field in ${node}, got ${name}`);
      const parts: NodeValue[] = [];
      while (this.peek() !== '}' && !isField(this.peek())) parts.push(this.value());
      fields[name.slice(1)] = parts.length === 1 ? parts[0]! : parts;
    }
    this.next();
    return { node, fields };
  }

  private list(): NodeValue[] {
    const items: NodeValue[] = [];
    while (this.peek() !== ')') items.push(this.value());
    this.next();
    return items;
  }

  done(): boolean {
    return this.pos >= this.tokens.length;
  }
}

/** Parses the text form of a `pg_node_tree`. Throws on malformed input. */
export function parseNodeTree(text: string): NodeValue {
  const reader = new Reader(tokenize(text));
  const value = reader.value();
  if (!reader.done()) throw new Error('unexpected text after the node tree');
  return value;
}

function isObject(value: NodeValue | undefined, node: string): value is NodeObject {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && value.node === node
  );
}

export interface ColumnOrigin {
  /** The oid of the relation the column comes from, as text. */
  readonly relation: string;
  /** The column's number in that relation. */
  readonly column: number;
}

/**
 * For a view's `_RETURN` rule (`ev_action::text`), maps each view column
 * number to the table column it reads directly, when it is a plain column
 * reference. Postgres records this as `resorigtbl` and `resorigcol` on the
 * top-level target list, through subqueries and CTEs.
 */
export function viewColumnOrigins(evAction: string): Map<number, ColumnOrigin> {
  const tree = parseNodeTree(evAction);
  const query = Array.isArray(tree) ? tree[0] : tree;
  if (!isObject(query, 'QUERY')) throw new Error('view rule is not a query');
  const targets = query.fields.targetList;
  const origins = new Map<number, ColumnOrigin>();
  if (!Array.isArray(targets)) return origins;
  for (const entry of targets) {
    if (!isObject(entry, 'TARGETENTRY') || entry.fields.resjunk === 'true') continue;
    const relation = entry.fields.resorigtbl;
    const column = Number(entry.fields.resorigcol);
    if (typeof relation !== 'string' || relation === '0' || column <= 0) continue;
    origins.set(Number(entry.fields.resno), { relation, column });
  }
  return origins;
}
