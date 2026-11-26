// A tiny Markdown reader for source data. Pure.
//
// The content is untrusted text. This reads only what the reader view writes:
// headings, paragraphs, lists, and `*emphasis*` and `**strong**`, each line
// on its own. It returns data, not markup. The React renderer turns the data
// into elements, so nothing here, and nothing after it, builds HTML. A
// backslash makes the next character plain text.

export type Inline = { kind: 'text' | 'strong' | 'em'; text: string };

export type Block =
  | { kind: 'heading'; level: number; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] };

/** The most blocks read from one source. Longer content is cut. */
export const MAX_BLOCKS = 5000;

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^[-+]\s+(.*)$/;
const NUMBERED = /^\d+[.)]\s+(.*)$/;

/** Remove the backslashes that make a character plain. */
function unescape(text: string): string {
  return text.replace(/\\([\s\S])/g, '$1');
}

/** The end of a run that starts at `from` and closes with `mark`, or -1. Escapes are skipped. */
function closing(text: string, from: number, mark: string): number {
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '\\') at += 1;
    else if (text.startsWith(mark, at) && at > from) return at;
  }
  return -1;
}

/** Split a line into text, strong, and emphasis runs. An unclosed mark is plain text. */
export function parseInline(line: string): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const flush = (): void => {
    if (plain !== '') out.push({ kind: 'text', text: unescape(plain) });
    plain = '';
  };
  let at = 0;
  while (at < line.length) {
    const char = line[at]!;
    if (char === '\\') {
      plain += line.slice(at, at + 2);
      at += 2;
      continue;
    }
    if (char === '*') {
      const mark = line.startsWith('**', at) ? '**' : '*';
      const end = closing(line, at + mark.length, mark);
      if (end !== -1) {
        flush();
        out.push({
          kind: mark === '**' ? 'strong' : 'em',
          text: unescape(line.slice(at + mark.length, end)),
        });
        at = end + mark.length;
        continue;
      }
    }
    plain += char;
    at += 1;
  }
  flush();
  return out;
}

/** Read Markdown into blocks. Each non-empty line is one block, and list items group. */
export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of markdown.split('\n')) {
    if (blocks.length >= MAX_BLOCKS) break;
    const line = raw.trim();
    if (line === '') continue;
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1]!.length, inline: parseInline(heading[2]!) });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      const ordered = numbered !== null;
      const last = blocks[blocks.length - 1];
      if (last?.kind === 'list' && last.ordered === ordered) {
        last.items.push(parseInline(item[1]!));
      } else {
        blocks.push({ kind: 'list', ordered, items: [parseInline(item[1]!)] });
      }
      continue;
    }
    blocks.push({ kind: 'paragraph', inline: parseInline(line) });
  }
  return blocks;
}
