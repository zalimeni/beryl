'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Sheet } from '../../../components/ui/sheet';
import {
  addToBasket,
  sendBasketNow,
  type AddToBasketResult,
  type SendBasketResult,
} from './basket-actions';
import { SendNow } from './send-now';
import './basket.css';

/** One recipe to add, with its batch. */
export interface BasketAdd {
  recipeId: string;
  batch: number;
}

type Phase =
  | { step: 'added'; text: string; basketCount: number }
  | { step: 'sent'; result: Extract<SendBasketResult, { status: 'sent' }> };

function CheckMark() {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * "Add to groceries" and "Add the week to groceries" (#390). Pressing it puts
 * the recipes in the household's basket and opens a small sheet: a check mark
 * and one plain line ("Added 8 items from Chilli"), then "Review and send",
 * "Send now", and "Keep adding". Nothing is sent by the add.
 *
 * "Send now" sends the basket with the review's defaults, then shows the
 * share-sheet step of the Groceries page (`SendNow`) in the same sheet.
 */
export function AddToBasketButton({
  entries,
  label,
  className = 'btn btn-secondary',
}: {
  entries: readonly BasketAdd[];
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [adding, startAdding] = useTransition();
  const [sending, startSending] = useTransition();

  const add = () => {
    if (adding) return;
    setError(null);
    startAdding(async () => {
      let res: AddToBasketResult;
      try {
        res = await addToBasket(entries);
      } catch {
        res = { status: 'error', message: 'Something went wrong. Try again.' };
      }
      if (res.status === 'error') {
        setError(res.message);
        return;
      }
      setPhase({ step: 'added', text: res.text, basketCount: res.basketCount });
      setSendError(null);
      setOpen(true);
    });
  };

  const sendNow = () => {
    if (sending) return;
    setSendError(null);
    startSending(async () => {
      let res: SendBasketResult;
      try {
        res = await sendBasketNow();
      } catch {
        res = {
          status: 'error',
          message:
            'The send may not have finished. Check the Groceries page before you send again.',
        };
      }
      if (res.status === 'error') setSendError(res.message);
      else setPhase({ step: 'sent', result: res });
    });
  };

  const close = () => setOpen(false);

  return (
    <>
      <button type="button" className={className} aria-disabled={adding} onClick={add}>
        {label}
      </button>
      {error === null ? null : (
        <p role="alert" className="error basket-add-error">
          {error}
        </p>
      )}
      <Sheet open={open} onClose={close} title="Groceries basket">
        <div className="basket-sheet">
          {phase?.step === 'added' ? (
            <>
              <p className="basket-added" role="status">
                <CheckMark />
                <span>{phase.text}</span>
              </p>
              <p className="hint">
                Noted. {plural(phase.basketCount, 'recipe')} in the basket. Keep planning, and send
                when you are ready.
              </p>
              {sendError === null ? null : (
                <p role="alert" className="error">
                  {sendError}
                </p>
              )}
              <div className="basket-sheet-actions">
                <Link href="/groceries/review" className="btn btn-primary" onClick={close}>
                  Review and send
                </Link>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-disabled={sending}
                  onClick={sendNow}
                >
                  {sending ? 'Sending' : 'Send now'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={close}>
                  Keep adding
                </button>
              </div>
            </>
          ) : null}
          {phase?.step === 'sent' ? (
            <>
              <p className="basket-added" role="status">
                <CheckMark />
                <span>
                  Sent: {phase.result.queued} queued, {phase.result.merged} merged,{' '}
                  {phase.result.skipped} skipped.
                </span>
              </p>
              {phase.result.byName > 0 ? (
                <p className="hint">
                  {plural(phase.result.byName, 'item')} had no kind yet, so{' '}
                  {phase.result.byName === 1 ? 'it went' : 'they went'} by name only.
                </p>
              ) : null}
              {phase.result.basketCleared ? null : (
                <p role="alert" className="error">
                  The recipes could not be taken out of the basket. Take them out in the review
                  before you send again.
                </p>
              )}
              <SendNow
                text={phase.result.share?.text ?? null}
                count={phase.result.share?.count ?? 0}
                rest={phase.result.share?.rest ?? 0}
              />
              <div className="basket-sheet-actions">
                <button type="button" className="btn btn-secondary" onClick={close}>
                  Done
                </button>
              </div>
            </>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}
