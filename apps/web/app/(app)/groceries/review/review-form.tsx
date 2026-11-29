'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fixLineHref } from '../../../../lib/nav/redirects';
import {
  applyBuyInstead,
  applyPicks,
  type BuyInstead,
  type KindPick,
} from '../../../../lib/groceries/review-input';
import {
  batchSuffix,
  batchTimes,
  buildGroceryDraft,
  checkedAgo,
  HAVE_IT_LEVEL,
  NEED_IT_LEVEL,
  shouldPreTick,
  stockView,
  type StockLevel,
  type StockView,
  groupId,
  heldLines,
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
import {
  currentKindNote,
  ownKindNote,
  removeConfirmText,
  catalogIdOf,
  type FixResult,
} from '../../../../lib/groceries/review-fix';
import {
  removeLineFromRecipe,
  sendReview,
  setKindAlways,
  setKindForRecipe,
  undoRemoveLine,
  type SendReviewResult,
} from '../actions';
import type { RemovedLine } from '../../../../lib/recipes/line-removal';
import { stockNote } from '../../../../lib/groceries/review-stock-input';
import type { ReviewStock } from '../../../../lib/groceries/review-stock';
import { StockChips } from '../../../../components/stock-chips';
import { saveStockLevel, type StockResult } from '../pantry/actions';
import { SendNow } from '../send-now';
import { formatLine } from '../../../../lib/groceries/format';

interface Props {
  recipeIds: string[];
  /** The basket rows this review was built from; empty for a `?recipes=` review (#390). */
  basket: { id: string; batch: number }[];
  /** The batch of each recipe that is not 1. */
  batches: Record<string, number>;
  lines: RecipeLineInput[];
  openLines: OpenLineWithText[];
  /** The kept stock answers and the interval (#376). */
  stock: ReviewStock;
  /** When the page was made, as an ISO time. The "ask again" rule counts from it. */
  nowIso: string;
  backHref: string;
  backLabel: string;
}

const KINDS = Object.keys(KIND_LABELS) as GroceryBuyAs[];

export function ReviewForm({
  recipeIds,
  basket,
  batches,
  lines,
  openLines,
  stock,
  nowIso,
  backHref,
  backLabel,
}: Props) {
  const router = useRouter();
  const [picks, setPicks] = useState<KindPick[]>([]);
  const [buyInstead, setBuyInstead] = useState<BuyInstead[]>([]);
  const [asWritten, setAsWritten] = useState<BuyInstead[]>([]);
  const [edits, setEdits] = useState<Record<string, Partial<GroupChoice>>>({});
  const [result, setResult] = useState<SendReviewResult | null>(null);
  const [pending, startTransition] = useTransition();

  // The same draft that the server builds. The open lines come from the
  // page, which loads them again after every response.
  const draft = useMemo(
    () => buildGroceryDraft(applyPicks(applyBuyInstead(lines, buyInstead), picks), openLines),
    [lines, openLines, picks, buyInstead],
  );
  // Lines the recipe makes itself ("the sauce"). They are not bought unless chosen.
  const madeLines = lines.filter((l) => l.madeInRecipe);
  const isBuyInstead = (l: RecipeLineInput) =>
    buyInstead.some((b) => b.recipeId === l.recipeId && b.position === l.position);
  const toggleBuyInstead = (l: RecipeLineInput) =>
    setBuyInstead((prev) =>
      isBuyInstead(l)
        ? prev.filter((b) => !(b.recipeId === l.recipeId && b.position === l.position))
        : [...prev, { recipeId: l.recipeId, position: l.position }],
    );
  // Flagged lines that a batch holds back: fix them, or add them as written.
  const held = useMemo(() => heldLines(lines), [lines]);
  const isAsWritten = (l: RecipeLineInput) =>
    asWritten.some((b) => b.recipeId === l.recipeId && b.position === l.position);
  const toggleAsWritten = (l: RecipeLineInput) =>
    setAsWritten((prev) =>
      isAsWritten(l)
        ? prev.filter((b) => !(b.recipeId === l.recipeId && b.position === l.position))
        : [...prev, { recipeId: l.recipeId, position: l.position }],
    );
  // Stock (#376, #436). A level set on this page counts as today and resets
  // the estimate. A kept one comes from the page, and the stock rules decide
  // what it says now (the "ask again" interval, the estimate, the mode).
  const [answers, setAnswers] = useState<Record<string, StockLevel>>({});
  const [adjusting, setAdjusting] = useState<Record<string, boolean>>({});
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  /** What the review shows for a group's stock, or null when it asks nothing. */
  const stockOf = (g: DraftGroup): StockView | null => {
    const cid = catalogIdOf(g.key);
    if (!cid) return null;
    const given = answers[cid];
    const inputs =
      given === undefined
        ? stock
        : {
            ...stock,
            mode: stock.mode === 'always' ? ('smart' as const) : stock.mode,
            checks: { ...stock.checks, [cid]: { level: given, checkedAt: now } },
            uses: { ...stock.uses, [cid]: [] },
          };
    const view = stockView(g, cid, inputs, now);
    return view.asks ? view : null;
  };
  const stockTicks: Record<string, boolean | undefined> = {};
  for (const g of draft) {
    const view = stockOf(g);
    if (view) stockTicks[groupId(g)] = view.tick;
  }
  const choices = collectChoices(draft, edits, stockTicks);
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

  const [notice, setNotice] = useState<{
    result: FixResult;
    undo?: { recipeId: string; text: string; removed?: RemovedLine };
  } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [alwaysKind, setAlwaysKind] = useState<Record<string, GroceryBuyAs>>({});

  // A fix changes stored data. Show what happened, drop the picks and ticks
  // that no longer fit, and read everything again.
  const fix = (
    run: () => Promise<FixResult>,
    after: { groupId?: string; recipeId?: string; sources?: DraftGroup['sources'] },
  ) => {
    if (pending) return;
    startTransition(async () => {
      let res: FixResult;
      try {
        res = await run();
      } catch {
        res = { status: 'error', message: 'Something went wrong. Try again.' };
      }
      setConfirming(null);
      setNotice({
        result: res,
        undo:
          res.status === 'ok' && res.undoText !== undefined && res.recipeId
            ? { recipeId: res.recipeId, text: res.undoText, removed: res.removed }
            : undefined,
      });
      if (res.status === 'ok') {
        // Line positions can shift after a removal, so picks for that recipe go.
        const gone = after.recipeId;
        const own = after.sources ?? [];
        setBuyInstead((prev) => prev.filter((b) => b.recipeId !== gone));
        setAsWritten((prev) => prev.filter((b) => b.recipeId !== gone));
        setPicks((prev) =>
          prev.filter(
            (p) =>
              p.recipeId !== gone &&
              !own.some((o) => o.recipeId === p.recipeId && o.position === p.position),
          ),
        );
        const id = after.groupId;
        if (id) {
          setEdits((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }
      }
      router.refresh();
    });
  };

  // "Have it" saves Some, "Need it" saves Out, and a level chip saves that
  // level. The tick follows the level. Nothing changes on screen if the save fails.
  const answerStock = (g: DraftGroup, level: StockLevel) => {
    const cid = catalogIdOf(g.key);
    if (!cid || pending) return;
    startTransition(async () => {
      let res: StockResult;
      try {
        res = await saveStockLevel({ canonicalIngredientId: cid, level });
      } catch (error) {
        console.error('review: save stock answer failed', error);
        res = { status: 'error', message: 'Something went wrong. Try again.' };
      }
      if (res.status === 'ok') {
        setNotice(null);
        setAnswers((prev) => ({ ...prev, [cid]: level }));
        edit(g, { ticked: shouldPreTick(level, 'smart') });
      } else {
        setNotice({ result: { status: 'error', message: res.message } });
      }
    });
  };

  const send = () => {
    if (pending || blocked) return;
    startTransition(async () => {
      let res: SendReviewResult;
      try {
        res = await sendReview({
          recipeIds,
          picks,
          buyInstead,
          batches,
          asWritten,
          choices,
          basket,
        });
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
        <h2 id="sent-heading">Sync Groceries with Reminders</h2>
        <p role="status">
          {result.queued} queued, {result.merged} merged, {result.skipped} skipped.
        </p>
        {result.kindNotSaved ? (
          <p role="alert" className="error">
            A kind you picked could not be saved for next time.
          </p>
        ) : null}
        {result.sync === null ? null : (
          <>
            <h3>Queued ({result.sync.queued.length})</h3>
            {result.sync.queued.length === 0 ? (
              <p className="hint">Nothing queued.</p>
            ) : (
              <ul className="grocery-list">
                {result.sync.queued.map((line) => (
                  <li key={line.id}>{formatLine(line).text}</li>
                ))}
              </ul>
            )}
            <h3>On the list ({result.sync.onList.length})</h3>
            {result.sync.onList.length === 0 ? (
              <p className="hint">Nothing on the list yet.</p>
            ) : (
              <ul className="grocery-list">
                {result.sync.onList.map((line) => (
                  <li key={line.id}>{formatLine(line).text}</li>
                ))}
              </ul>
            )}
          </>
        )}
        <SendNow
          text={result.share?.text ?? null}
          count={result.share?.count ?? 0}
          rest={result.share?.rest ?? 0}
        />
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

  /** The recipes that a group's lines come from, with those lines, for "Just this recipe". */
  const recipesOf = (g: DraftGroup) => {
    const byRecipe = new Map<
      string,
      {
        recipeId: string;
        title: string;
        lines: { position: number; originalText: string }[];
        own: (GroceryBuyAs | null | undefined)[];
      }
    >();
    for (const src of g.sources) {
      const line = lines.find((l) => l.recipeId === src.recipeId && l.position === src.position);
      if (!line) continue;
      const entry = byRecipe.get(src.recipeId) ?? {
        recipeId: src.recipeId,
        title: line.recipeTitle,
        lines: [],
        own: [],
      };
      entry.lines.push({ position: src.position, originalText: line.originalText });
      entry.own.push(line.lineBuyAs);
      byRecipe.set(src.recipeId, entry);
    }
    return [...byRecipe.values()];
  };

  const menu = (g: DraftGroup, id: string) => {
    const catalogId = catalogIdOf(g.key);
    const chosen = alwaysKind[id] ?? g.buyAs ?? 'whole';
    return (
      <details className="review-menu">
        <summary>Fix {g.name}</summary>
        <p className="hint">{currentKindNote(g.buyAs)}</p>
        {catalogId ? (
          <>
            <div className="field">
              <label htmlFor={`always-${id}`}>Buy {g.name} as</label>
              <select
                id={`always-${id}`}
                value={chosen}
                disabled={pending}
                onChange={(e) =>
                  setAlwaysKind((prev) => ({ ...prev, [id]: e.target.value as GroceryBuyAs }))
                }
              >
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={pending}
                onClick={() =>
                  fix(() => setKindAlways({ canonicalIngredientId: catalogId, kind: chosen }), {
                    groupId: id,
                    sources: g.sources,
                  })
                }
              >
                Always
              </button>
              {recipesOf(g).map((r, _i, all) => {
                const own = ownKindNote(r.own);
                const who = all.length > 1 ? r.title : 'this recipe';
                return (
                  <span key={r.recipeId}>
                    {own ? (
                      <span className="hint">{all.length > 1 ? `${r.title}: ${own}` : own}</span>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={pending}
                      onClick={() =>
                        fix(
                          () =>
                            setKindForRecipe({
                              recipeId: r.recipeId,
                              lines: r.lines,
                              kind: chosen,
                            }),
                          { groupId: id, sources: g.sources },
                        )
                      }
                    >
                      {all.length > 1 ? `Just ${r.title}` : 'Just this recipe'}
                    </button>
                    {own ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={pending}
                        onClick={() =>
                          fix(
                            () =>
                              setKindForRecipe({
                                recipeId: r.recipeId,
                                lines: r.lines,
                                kind: null,
                              }),
                            { groupId: id, sources: g.sources },
                          )
                        }
                      >
                        {`Clear for ${who}`}
                      </button>
                    ) : null}
                  </span>
                );
              })}
            </div>
          </>
        ) : (
          <p className="hint">This line has no catalog ingredient, so its kind cannot be saved.</p>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={pending || (!catalogId && !choices[id]?.ticked)}
          onClick={() => (catalogId ? answerStock(g, HAVE_IT_LEVEL) : edit(g, { ticked: false }))}
        >
          Have it
        </button>
        {g.sources.map((src) => {
          const line = lines.find(
            (l) => l.recipeId === src.recipeId && l.position === src.position,
          );
          if (!line) return null;
          const lineId = `${src.recipeId}:${src.position}`;
          return confirming === lineId ? (
            <div key={lineId} role="group" aria-label={`Remove ${line.originalText}`}>
              <p>{removeConfirmText(line.originalText, line.recipeTitle)}</p>
              <button
                type="button"
                className="btn btn-primary"
                disabled={pending}
                onClick={() =>
                  fix(
                    () =>
                      removeLineFromRecipe({
                        recipeId: src.recipeId,
                        position: src.position,
                        originalText: line.originalText,
                      }),
                    { recipeId: src.recipeId, groupId: id },
                  )
                }
              >
                Remove
              </button>{' '}
              <button
                type="button"
                className="btn btn-secondary"
                disabled={pending}
                onClick={() => setConfirming(null)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              key={lineId}
              type="button"
              className="btn btn-secondary"
              disabled={pending}
              onClick={() => setConfirming(lineId)}
            >
              {g.sources.length > 1 ? `Remove from ${line.recipeTitle}` : 'Remove from recipe'}
            </button>
          );
        })}
      </details>
    );
  };

  /**
   * Have it / Need it, with the last answer pre-selected while it holds, and
   * an "Adjust" link that opens the level chips (#436).
   */
  const stockQuestion = (g: DraftGroup, id: string) => {
    const view = stockOf(g);
    if (!view) return null;
    const cid = catalogIdOf(g.key) as string;
    const note = stock.mode === 'always' ? null : stockNote(view, checkedAgo);
    const open = adjusting[id] === true;
    return (
      <fieldset className="review-stock">
        <legend>Stock of {g.name}</legend>
        {(['have', 'need'] as const).map((choice) => (
          <label key={choice} className="check">
            <input
              type="radio"
              name={`stock-${id}`}
              checked={view.selected === choice}
              disabled={pending}
              onChange={() => answerStock(g, choice === 'have' ? HAVE_IT_LEVEL : NEED_IT_LEVEL)}
            />
            <span>{choice === 'have' ? 'Have it' : 'Need it'}</span>
          </label>
        ))}
        <p className="hint">
          {note ?? (stock.mode === 'always' ? 'Asked every time.' : 'Not checked lately.')}{' '}
          <button
            type="button"
            className="btn-link"
            aria-expanded={open}
            onClick={() => setAdjusting((prev) => ({ ...prev, [id]: !open }))}
          >
            Adjust<span className="visually-hidden"> stock of {g.name}</span>
          </button>
        </p>
        {open ? (
          <StockChips
            name={g.name}
            value={answers[cid] ?? view.level}
            disabled={pending}
            buyNow
            onPick={(level) => answerStock(g, level)}
          />
        ) : null}
      </fieldset>
    );
  };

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
        {stockQuestion(g, id)}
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
        {menu(g, id)}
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
      {notice ? (
        <p
          role={notice.result.status === 'error' ? 'alert' : 'status'}
          className={notice.result.status === 'error' ? 'error' : 'hint'}
        >
          {notice.result.message}{' '}
          {notice.undo ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={pending}
              onClick={() => {
                const undo = notice.undo;
                if (undo) {
                  fix(() => undoRemoveLine(undo), {
                    recipeId: undo.recipeId,
                  });
                }
              }}
            >
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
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
      {held.length > 0 ? (
        <section aria-labelledby="held-heading">
          <h2 id="held-heading">Cannot scale</h2>
          <p className="hint">
            These lines cannot be scaled for the batch. Fix the line, or add it as written. A line
            left alone is not sent.
          </p>
          <ul className="review-list">
            {held.map((l) => (
              <li key={`${l.recipeId}:${l.position}`} className="review-row">
                <p>
                  {l.originalText}
                  {isAsWritten(l) ? batchSuffix(l.batch ?? 1) : ''}
                </p>
                <p className="hint">
                  {l.recipeTitle}, {batchTimes(l.batch ?? 1)}.
                  {isAsWritten(l) ? ' Will be sent as written.' : ''}
                </p>
                <Link
                  href={l.lineId ? fixLineHref(l.recipeId, l.lineId) : `/recipes/${l.recipeId}`}
                  className="btn btn-secondary"
                >
                  Fix line
                  <span className="visually-hidden"> {l.originalText}</span>
                </Link>{' '}
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={isAsWritten(l)}
                  disabled={pending}
                  onClick={() => toggleAsWritten(l)}
                >
                  Add as written
                  <span className="visually-hidden"> {l.originalText}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {madeLines.length > 0 ? (
        <details className="review-made">
          <summary>Made in the recipe ({madeLines.length})</summary>
          <p className="hint">These name a part the recipe makes, so they are not sent.</p>
          <ul className="review-list">
            {madeLines.map((l) => (
              <li key={`${l.recipeId}:${l.position}`} className="review-row">
                <p>{l.originalText}</p>
                <p className="hint">
                  {l.recipeTitle}. Made as: {l.madeInRecipe}.
                  {isBuyInstead(l) ? ' Will be bought.' : ''}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={pending}
                  onClick={() => toggleBuyInstead(l)}
                >
                  {isBuyInstead(l) ? 'Leave it out' : 'Buy this instead'}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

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
