'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cookFocusUrl, isCookFocus } from '../../../../lib/recipes/cook-focus';
import { createWakeLock, type WakeLockStatus } from '../../../../lib/recipes/wake-lock';
import { CookedToday } from './cooked-today';
import './cook-focus.css';

const WAKE_NOTE = 'Your phone may sleep. Turn off auto-lock in Settings if needed.';

/**
 * Focus mode for cooking (#33). It draws the "Start cooking" button, and in
 * focus mode a slim strip with the title and Done. The mode lives in the
 * address (`?cook=1`). The shell is hidden by CSS on the `cook-focus` class
 * of the body. Starting pushes a history entry, so the back gesture leaves
 * focus mode and not the page.
 */
export function CookFocus({ recipeId, title }: { recipeId: string; title: string }) {
  const focused = isCookFocus(useSearchParams());
  const [finished, setFinished] = useState(false);
  const [wake, setWake] = useState<WakeLockStatus>('idle');
  const pushed = useRef(false);
  const doneButton = useRef<HTMLButtonElement>(null);

  function setUrl(on: boolean, mode: 'push' | 'replace') {
    const { pathname, search, hash } = window.location;
    const url = cookFocusUrl({ pathname, search, hash, on });
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }

  function start() {
    setFinished(false);
    pushed.current = true;
    setUrl(true, 'push');
  }

  // Leave focus mode. A pushed entry is undone with back; after a reload
  // there is none to undo, so the address is rewritten in place.
  function leave() {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    } else {
      setUrl(false, 'replace');
    }
  }

  function done() {
    leave();
    setFinished(true);
  }

  useEffect(() => {
    if (!focused) return;
    document.body.classList.add('cook-focus');
    doneButton.current?.focus();
    const lock = createWakeLock(setWake);
    lock.start();
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') leave();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('cook-focus');
      document.removeEventListener('keydown', onKey);
      lock.stop();
      setWake('idle');
    };
    // `leave` only reads refs and the window, so it is safe to leave out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  if (focused) {
    return (
      <div className="cook-strip">
        <h1 className="cook-strip-title">{title}</h1>
        <button type="button" className="btn" ref={doneButton} onClick={done}>
          Done
        </button>
        {wake === 'unsupported' || wake === 'refused' ? (
          <p className="hint cook-wake-note" role="status">
            {WAKE_NOTE}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <>
      {finished ? (
        <section className="card cook-finished" aria-labelledby="cook-finished-title">
          <h2 id="cook-finished-title" className="card-title">
            All done?
          </h2>
          <CookedToday recipeId={recipeId} label="Mark cooked" />
          <button type="button" className="btn btn-secondary" onClick={() => setFinished(false)}>
            Not now
          </button>
        </section>
      ) : null}
      <p>
        <button type="button" className="btn" onClick={start}>
          Start cooking
        </button>
      </p>
    </>
  );
}
