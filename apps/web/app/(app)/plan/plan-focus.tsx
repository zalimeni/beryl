'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { focusDay, localDate } from '@beryl/core';

/** Where this device remembers the last focus day it showed. */
export const FOCUS_STORAGE_KEY = 'beryl:plan-focus-day';
/** The class that plays the short animation on the focus card. */
export const ARRIVE_CLASS = 'plan-day-arrive';
/** How often the open page checks whether the day has changed. */
const CHECK_EVERY_MS = 60_000;
/** The least time between two refreshes, so a clock that disagrees with the server cannot loop. */
const REFRESH_MIN_MS = 30_000;

function readSeen(): string | null {
  try {
    return window.localStorage.getItem(FOCUS_STORAGE_KEY);
  } catch {
    // Storage can be blocked. Then the animation never plays, and nothing else changes.
    return null;
  }
}

function writeSeen(date: string): void {
  try {
    window.localStorage.setItem(FOCUS_STORAGE_KEY, date);
  } catch {
    // See readSeen.
  }
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Looks after the focus card of the current week (#445). It draws nothing.
 *
 * - On load it scrolls the focus card into view, unless the address names a day
 *   (`#day-…`), which the person asked for.
 * - When the focus day is not the one this device last showed, it plays a short
 *   animation on the card. With reduced motion there is none: the card just
 *   shows its end state. A day that was never seen on this device does not animate.
 * - While the page is open, it checks the day when the page becomes visible
 *   again and once a minute, and asks the server for a fresh page when the focus
 *   day, its label, or the household date has changed.
 */
export function PlanFocus({
  focusDate,
  label,
  today,
  timeZone,
  current,
  cardId,
}: {
  focusDate: string;
  label: string;
  today: string;
  timeZone: string | null;
  /** True when the week shown holds the focus day. Other weeks do nothing. */
  current: boolean;
  /** The id of the focus card's element. */
  cardId: string;
}) {
  const router = useRouter();
  const first = useRef(true);
  const lastRefresh = useRef(0);
  const shown = useRef({ focusDate, label, today });
  useEffect(() => {
    shown.current = { focusDate, label, today };
  }, [focusDate, label, today]);

  useEffect(() => {
    if (!current) return;
    const card = document.getElementById(cardId);
    if (!card) return;
    const seen = readSeen();
    if (seen !== null && seen !== focusDate && !reducedMotion()) {
      card.classList.add(ARRIVE_CLASS);
      card.addEventListener('animationend', () => card.classList.remove(ARRIVE_CLASS), {
        once: true,
      });
    }
    writeSeen(focusDate);
    // A link to a day, such as back from adding a meal, keeps its own scroll.
    const named = first.current && window.location.hash.startsWith('#day-');
    first.current = false;
    if (!named) card.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [current, focusDate, cardId]);

  useEffect(() => {
    if (!current) return;
    function check() {
      if (document.visibilityState !== 'visible') return;
      const now = new Date();
      const wanted = focusDay(now, timeZone);
      const { focusDate: seenFocus, label: seenLabel, today: seenToday } = shown.current;
      const same =
        wanted.focusDate === seenFocus &&
        wanted.label === seenLabel &&
        localDate(now, timeZone) === seenToday;
      if (same || now.getTime() - lastRefresh.current < REFRESH_MIN_MS) return;
      lastRefresh.current = now.getTime();
      router.refresh();
    }
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [current, timeZone, router]);

  return null;
}
