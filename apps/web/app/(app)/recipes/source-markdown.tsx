import { Fragment, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from '../../../lib/recipe-sources/markdown';

// A safe renderer for source data. The content is untrusted text. This reads
// it with `parseMarkdown` and outputs only headings, paragraphs, lists, and
// emphasis, as React elements. React escapes every string, so markup in the
// content shows as text. Nothing here sets HTML, and nothing makes a link.

function runs(parts: readonly Inline[]): ReactNode {
  return parts.map((part, index) => {
    if (part.kind === 'strong') return <strong key={index}>{part.text}</strong>;
    if (part.kind === 'em') return <em key={index}>{part.text}</em>;
    return <Fragment key={index}>{part.text}</Fragment>;
  });
}

function heading(level: number, children: ReactNode, key: number): ReactNode {
  // The sheet's own title is the h2, so a heading in the content starts at h3.
  switch (Math.min(level + 2, 6)) {
    case 3:
      return <h3 key={key}>{children}</h3>;
    case 4:
      return <h4 key={key}>{children}</h4>;
    case 5:
      return <h5 key={key}>{children}</h5>;
    default:
      return <h6 key={key}>{children}</h6>;
  }
}

function render(block: Block, key: number): ReactNode {
  switch (block.kind) {
    case 'heading':
      return heading(block.level, runs(block.inline), key);
    case 'list': {
      const items = block.items.map((item, index) => <li key={index}>{runs(item)}</li>);
      return block.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
    }
    default:
      return <p key={key}>{runs(block.inline)}</p>;
  }
}

/** Source data as text and minimal Markdown. */
export function SourceMarkdown({ content }: { content: string }) {
  return <div className="source-text">{parseMarkdown(content).map(render)}</div>;
}
