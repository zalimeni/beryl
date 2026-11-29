'use client';

import { useEffect, useRef } from 'react';
import { fillTimeZoneFromBrowser } from '../app/(app)/settings/household/zone-actions';

const ASKED_KEY = 'beryl:time-zone-asked';

/**
 * Tells the server which time zone this browser is in, once per browser
 * session, so a household that never opens Settings still gets the right
 * "today". The server decides: it fills the household time zone only while it
 * is empty and nobody has chosen a value, and it never overwrites. It draws
 * nothing and fails quietly.
 */
export function FillTimeZone() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try {
      if (window.sessionStorage.getItem(ASKED_KEY) === '1') return;
    } catch {
      // Storage can be blocked. Ask anyway: the server call is cheap and idempotent.
    }
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    fillTimeZoneFromBrowser(zone)
      .then(() => {
        try {
          window.sessionStorage.setItem(ASKED_KEY, '1');
        } catch {
          // Not remembered. It asks again next time.
        }
      })
      .catch((error: unknown) => {
        console.error('fill time zone failed', error instanceof Error ? error.name : 'unknown');
      });
  }, []);

  return null;
}
