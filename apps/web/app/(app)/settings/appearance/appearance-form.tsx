'use client';

import { useRef, useState, useTransition } from 'react';
import { applyAppearance } from '../../../../lib/appearance/apply';
import {
  DENSITIES,
  DENSITY_LABELS,
  THEMES,
  THEME_LABELS,
  type Appearance,
} from '../../../../lib/appearance/settings';
import { applyThemeColor, documentThemeColorHost } from '../../../../lib/appearance/theme-color';
import { saveAppearance, saveAppearanceInPlace } from './actions';

const DENSITY_HINTS = {
  roomy: 'Recipes show as cards with a picture tile.',
  compact: 'Recipes show as one row each, so more fit on screen.',
} as const;

type Status = 'idle' | 'saved' | 'error';

interface AppearanceFormProps {
  /** What is saved on this device now. */
  initial: Appearance;
  /** True when the page came back from the no-JavaScript save. */
  justSaved: boolean;
}

/**
 * The theme and density choices.
 *
 * Without JavaScript this is a plain form that posts to `saveAppearance`,
 * with a Save button inside `noscript`. With JavaScript, each change shows
 * on the page at once, by setting `data-theme` and `data-density` on the
 * `html` element and updating the browser bar colour, and saves in the background. There is no Save step. If the
 * save fails, the page goes back to the last saved choice and says so.
 */
export function AppearanceForm({ initial, justSaved }: AppearanceFormProps) {
  const [choice, setChoice] = useState<Appearance>(initial);
  const [status, setStatus] = useState<Status>(justSaved ? 'saved' : 'idle');
  const [, startTransition] = useTransition();
  // The last choice the server confirmed, and a count of requests, so a late
  // answer to an older change cannot undo a newer one.
  const confirmed = useRef<Appearance>(initial);
  const latest = useRef(0);

  /** Show a choice on the page at once: the theme, the density, and the browser bar colour. */
  function show(appearance: Appearance) {
    applyAppearance(document.documentElement, appearance);
    applyThemeColor(documentThemeColorHost(document), appearance.theme);
  }

  function change(next: Appearance) {
    setChoice(next);
    setStatus('idle');
    show(next);

    const request = ++latest.current;
    const body = new FormData();
    body.set('theme', next.theme);
    body.set('density', next.density);

    startTransition(async () => {
      let ok = false;
      try {
        ok = (await saveAppearanceInPlace(body)).ok;
      } catch {
        ok = false;
      }
      if (ok) confirmed.current = next;
      if (request !== latest.current) return;
      if (ok) {
        setStatus('saved');
      } else {
        // Put the page back to what is really saved.
        setChoice(confirmed.current);
        show(confirmed.current);
        setStatus('error');
      }
    });
  }

  return (
    <form action={saveAppearance} className="form">
      <fieldset>
        <legend>Theme</legend>
        <div className="choices">
          {THEMES.map((value) => (
            <label key={value} className="check">
              <input
                type="radio"
                name="theme"
                value={value}
                checked={choice.theme === value}
                onChange={() => change({ ...choice, theme: value })}
              />
              {THEME_LABELS[value]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>List density</legend>
        <div className="choices">
          {DENSITIES.map((value) => (
            <label key={value} className="check">
              <input
                type="radio"
                name="density"
                value={value}
                checked={choice.density === value}
                aria-describedby={`density-${value}-hint`}
                onChange={() => change({ ...choice, density: value })}
              />
              {DENSITY_LABELS[value]}
            </label>
          ))}
        </div>
        <ul className="hint-list">
          {DENSITIES.map((value) => (
            <li key={value} id={`density-${value}-hint`} className="hint">
              {DENSITY_LABELS[value]}: {DENSITY_HINTS[value]}
            </li>
          ))}
        </ul>
      </fieldset>

      {/* Only shown when scripts do not run. With scripts, changes save by themselves. */}
      <noscript>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary">
            Save
          </button>
        </div>
      </noscript>

      {/* Always in the page, so a screen reader announces what appears in it. */}
      <p role="status" aria-live="polite" className="hint appearance-status">
        {status === 'saved' ? 'Saved' : ''}
      </p>
      {status === 'error' ? (
        <p role="alert" className="error">
          Could not save. The page went back to your last saved choice. Try again.
        </p>
      ) : null}
    </form>
  );
}
