'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { applyPicks, type KindPick } from '../../../../lib/groceries/review-input';
import {
  buildGroceryDraft,
  groupId,
  type DraftGroup,
  type GroceryBuyAs,
  type GroupChoice,
  type OpenLineWithText,
  type RecipeLineInput,
} from '@beryl/core';
import {
  collectChoices,
  conflictNote,
  existingNote,
  KIND_LABELS,
  pantryNeeded,
  sendBlockedReason,
} from '../../../../lib/groceries/review-view';
import { shortcutRunUrl } from '../../../../lib/groceries/shortcut';
import { sendReview, type SendReviewResult } from '../actions';

interface Props {
  recipeIds: string[];
  lines: RecipeLineInput[];
  openLines: OpenLineWithText[];
  backHref: string;
  backLabel: string;
}

const KINDS = Object.keys(KIND_LABELS) as GroceryBuyAs[];

export function ReviewForm({ recipeIds, lines, openLines, backHref, backLabel }: Props) {
  const router = useRouter();
  const [picks, setPicks] = useState<KindPick[]>([]);
  const [edits, setEdits] = useState<Record<string, Partial<GroupChoice>>>({});
  const [result, setResult] = useState<SendReviewResult | null>(null);
  const [pending, startTransition] = useTransition();

  // The same draft that the server builds. The open lines come from the
  // page, which loads them again after every response.
  const draft = useMemo(
    () => buildGroceryDraft(applyPicks(lines, picks), openLines),
    [lines, openLines, picks],
  );
  const choices = collectChoices(draft, edits);
  const blocked = sendBlockedReason(draft, choices);

  const edit = (g: DraftGroup, patch: Partial<GroupChoice>) =>
    setEdits((prev) => ({ ...prev, [groupId(g)]: { ...prev[groupId(g)], ...patch } }));

  const pickKind = (g: DraftGroup, kind: GroceryBuyAs) =>
    setPicks((prev) => [
      ...prev.filter(
        (p) => !g.sources.some((s) => s.recipeId === p.recipeId && s.position === p.position),
      ),
      ...g.sources.map((s) => ({ recipeId: s.recipeId, position: s.position, kind })),
    ]);

  const send = () => {
    if (pending || blocked) return;
    startTransition(async () => {
      let res: SendReviewResult;
      try {
        res = await sendReview({ recipeIds, picks, choices });
      } catch {
        res = {
          status: 'error',
          message: 'The send may not have finished. Check the list before you send again.',
        };
      }
      setResult(res);
      // Whatever came back, read the open lines again before the next send.
      router.refresh();
    });
  };

  if (result?.status === 'sent') {
    return (
      <section aria-labelledby="sent-heading" className="card review-done">
        <h2 id="sent-heading">Sent to the list</h2>
        <p role="status">
          {result.queued} queued, {result.merged} merged, {result.skipped} skipped.
        </p>
        {result.kindNotSaved ? (
          <p role="alert" className="error">
            A kind you picked could not be saved for next time.
          </p>
        ) : null}
        <p>
          <a className="btn btn-primary" href={shortcutRunUrl()}>
            Run the Shortcut
          </a>
        </p>
        <p>
          <a className="btn btn-secondary" href={backHref}>
            {backLabel}
          </a>
        </p>
      </section>
    );
  }

  const notSure = draft.filter((g) => g.notSure);
  const rest = draft.filter((g) => !g.notSure);

  const row = (g: DraftGroup) => {
    const id = groupId(g);
    const c = choices[id] as GroupChoice;
    const note = existingNote(g);
    const textValue = edits[id]?.amountText ?? g.amountText ?? '';
    return (
      <li key={id} className="review-row">
        <label className="check">
          <input
            type="checkbox"
            checked={c.ticked}
            disabled={pending}
            onChange={(e) => edit(g, { ticked: e.target.checked })}
          />
          <span>{g.name}</span>
        </label>
        <p className="hint">{g.recipeTitles.join(', ')}</p>
        {g.conflict ? <p className="flag">{conflictNote(g.name)}</p> : null}
        {note ? <p className="hint">{note}</p> : null}
        {g.notSure && g.key.startsWith('c:') ? (
          <p className="hint">It is saved for next time.</p>
        ) : null}
        {g.buyAs === 'pantry' ? (
          <>
            <p className="hint">{pantryNeeded(g)}</p>
            {g.amountText ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={c.includeAmount}
                  disabled={pending}
                  onChange={(e) => edit(g, { includeAmount: e.target.checked })}
                />
                <span>Include amount</span>
              </label>
            ) : null}
          </>
        ) : null}
        {g.buyAs === 'measured' ? (
          <div className="field">
            <label htmlFor={`amount-${id}`}>Amount for {g.name}</label>
            <input
              id={`amount-${id}`}
              type="text"
              value={textValue}
              maxLength={200}
              disabled={pending}
              onChange={(e) => edit(g, { amountText: e.target.value })}
            />
          </div>
        ) : null}
        <div className="field">
          <label htmlFor={`kind-${id}`}>Kind for {g.name}</label>
          <select
            id={`kind-${id}`}
            value={g.buyAs ?? ''}
            disabled={pending}
            onChange={(e) => pickKind(g, e.target.value as GroceryBuyAs)}
          >
            {g.buyAs === null ? (
              <option value="" disabled>
                Pick a kind
              </option>
            ) : null}
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
      </li>
    );
  };

  return (
    <form
      className="review"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {notSure.length > 0 ? (
        <section aria-labelledby="not-sure-heading">
          <h2 id="not-sure-heading">Not sure</h2>
          <p className="hint">Pick a kind for each.</p>
          <ul className="review-list">{notSure.map(row)}</ul>
        </section>
      ) : null}
      <section aria-labelledby="items-heading">
        <h2 id="items-heading">Ingredients</h2>
        {rest.length === 0 ? <p className="hint">Nothing to buy for these recipes.</p> : null}
        <ul className="review-list">{rest.map(row)}</ul>
      </section>

      {result?.status === 'error' ? (
        <p role="alert" className="error">
          {result.message}
        </p>
      ) : null}
      {blocked ? <p className="hint">{blocked}</p> : null}
      <button
        type="submit"
        className="btn btn-primary review-send"
        disabled={pending || blocked !== null}
      >
        {pending ? 'Sending' : 'Send to list'}
      </button>
    </form>
  );
}
