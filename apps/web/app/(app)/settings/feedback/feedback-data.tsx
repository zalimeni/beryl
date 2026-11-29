'use client';

import { useState } from 'react';
import { loadFeedbackDataAction } from './actions';

/**
 * "Show data" for an import report. The data is loaded when it is first
 * shown, and drawn as plain preformatted text, never as markup or a link. It
 * is untrusted: it can hold anything a web page held.
 */
export function FeedbackData({ id }: { id: string }) {
  const [shown, setShown] = useState(false);
  const [text, setText] = useState<string | null | undefined>(undefined);
  const [note, setNote] = useState('');

  const toggle = () => {
    const next = !shown;
    setShown(next);
    if (next && text === undefined) {
      void loadFeedbackDataAction(id)
        .then(setText)
        .catch(() => setText(null));
    }
  };

  const copy = () => {
    if (!text) return;
    navigator.clipboard.writeText(text).then(
      () => setNote('Copied.'),
      () => setNote('Could not copy. Select the text instead.'),
    );
  };

  return (
    <div className="feedback-data">
      <button type="button" className="btn btn-secondary" onClick={toggle} aria-expanded={shown}>
        {shown ? 'Hide data' : 'Show data'}
      </button>
      {shown && text === undefined ? <p className="hint">Loading</p> : null}
      {shown && text === null ? <p className="hint">No data to show.</p> : null}
      {shown && text ? (
        <>
          <button type="button" className="btn btn-secondary" onClick={copy}>
            Copy
          </button>
          <span role="status" className="hint">
            {note}
          </span>
          <pre className="feedback-payload">{text}</pre>
        </>
      ) : null}
    </div>
  );
}
