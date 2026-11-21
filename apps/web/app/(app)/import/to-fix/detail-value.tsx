'use client';

import { useId, useState } from 'react';
import type { DetailEntry } from '../../../../lib/attention/detail';

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * One detail value. A long value shows cut, with "Show all" to expand it and
 * "Copy" to copy the whole text. A short value shows as plain text.
 */
export function DetailValue({ entry }: { entry: DetailEntry }) {
  const [expanded, setExpanded] = useState(false);
  const [copy, setCopy] = useState<CopyState>('idle');
  const textId = useId();
  const text = expanded ? entry.full : entry.value;

  function copyAll() {
    // The Clipboard API is missing on an insecure page, so check before use.
    const write = navigator.clipboard?.writeText(entry.full);
    if (!write) {
      setCopy('failed');
      return;
    }
    write.then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    );
  }

  return (
    <>
      <span id={textId} className="detail-text">
        {entry.href ? (
          <a href={entry.href} rel="noopener noreferrer">
            {text}
          </a>
        ) : (
          text
        )}
      </span>
      {entry.cut ? (
        <span className="detail-actions">
          <button
            type="button"
            className="btn btn-secondary"
            aria-expanded={expanded}
            aria-controls={textId}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Show less' : 'Show all'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={copyAll}>
            Copy
          </button>
          <span role="status">
            {copy === 'copied'
              ? 'Copied.'
              : copy === 'failed'
                ? 'Copy failed. Select the text and copy it.'
                : ''}
          </span>
        </span>
      ) : null}
    </>
  );
}
