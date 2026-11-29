'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { batchTimes } from '@beryl/core';
import { takeOutOfBasket } from '../basket-actions';

/**
 * The recipes in the basket, on the review step (#390), each with a way to
 * take it out. A recipe added by mistake can leave without a send. The page
 * reads the basket again after a change, and the form below starts fresh.
 */
export function BasketRecipes({
  recipes,
  batches,
}: {
  recipes: readonly { id: string; title: string }[];
  batches: Readonly<Record<string, number>>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const takeOut = (id: string) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      let res;
      try {
        res = await takeOutOfBasket(id);
      } catch {
        res = { status: 'error' as const, message: 'Something went wrong. Try again.' };
      }
      if (res.status === 'error') setError(res.message);
      router.refresh();
    });
  };

  return (
    <section aria-labelledby="basket-heading">
      <h2 id="basket-heading">In the basket</h2>
      <ul className="grocery-list">
        {recipes.map((r) => (
          <li key={r.id} className="grocery-row">
            <div className="grocery-row-text">
              <p className="grocery-row-title">{r.title}</p>
              {batches[r.id] === undefined ? null : (
                <p className="hint grocery-row-sub">
                  Batch size: {batchTimes(batches[r.id] as number)}
                </p>
              )}
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              aria-disabled={pending}
              aria-label={`Take ${r.title} out of the basket`}
              onClick={() => takeOut(r.id)}
            >
              Take out
            </button>
          </li>
        ))}
      </ul>
      {error === null ? null : (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
