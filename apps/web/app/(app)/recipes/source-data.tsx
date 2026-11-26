'use client';

import { useEffect, useState } from 'react';
import { Sheet } from '../../../components/ui/sheet';
import { isWebAddress } from '../../../lib/recipes/format';
import { SourceMarkdown } from './source-markdown';
import { loadSourceDataAction, type SourceDataResult } from './source-actions';
import './source-data.css';

type Loaded = SourceDataResult | { readonly status: 'loading' };

/**
 * A small, quiet "Source data" link and the sheet it opens. Show it only for
 * a recipe that has a source. The content loads when the sheet opens, so a
 * recipe page does not carry it. It is shown as text, never as markup.
 */
export function SourceDataLink({ recipeId }: { recipeId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-link source-link" onClick={() => setOpen(true)}>
        Source data
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Source data">
        <SourceBody recipeId={recipeId} />
      </Sheet>
    </>
  );
}

function SourceBody({ recipeId }: { recipeId: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

  useEffect(() => {
    let current = true;
    void loadSourceDataAction(recipeId)
      .then((result) => {
        if (current) setLoaded(result);
      })
      .catch(() => {
        if (current) {
          setLoaded({
            status: 'error',
            message: 'The source data could not be loaded. Try again.',
          });
        }
      });
    return () => {
      current = false;
    };
  }, [recipeId]);

  if (loaded.status === 'loading') {
    return (
      <p className="hint" role="status">
        Loading
      </p>
    );
  }
  if (loaded.status === 'none') return <p className="hint">This recipe has no source data.</p>;
  if (loaded.status === 'error') {
    return (
      <p role="alert" className="error">
        {loaded.message}
      </p>
    );
  }
  return (
    <div className="source-data">
      <dl className="source-meta">
        <div>
          <dt>Kind</dt>
          <dd>{loaded.kindLabel}</dd>
        </div>
        {loaded.url ? (
          <div>
            <dt>Address</dt>
            <dd>
              {isWebAddress(loaded.url) ? (
                <a href={loaded.url} rel="noopener noreferrer nofollow">
                  {loaded.url}
                </a>
              ) : (
                loaded.url
              )}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Captured</dt>
          <dd>{loaded.captured}</dd>
        </div>
      </dl>
      <p className="hint">This is the text the recipe was read from. It is kept as it came.</p>
      <SourceMarkdown content={loaded.content} />
    </div>
  );
}
