'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ShareFixesHost, useOfferShare } from '../../../../components/share-fixes';
import type { FormState } from '../../../../lib/forms';

// A fixed line or a resolved item leaves the list as soon as the page
// refreshes, and its form goes with it. So the result of the last action is
// shown here, above the list, where it stays until the next one.

const NoticeContext = createContext<(message: string) => void>(() => {});

/** Holds the last success message for the "To fix" list. */
export function ToFixNotice({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  return (
    <NoticeContext.Provider value={setMessage}>
      <p className="success to-fix-notice" role="status">
        {message}
      </p>
      <ShareFixesHost>{children}</ShareFixesHost>
    </NoticeContext.Provider>
  );
}

/** Pass a form's state. A success is shown in the notice above the list. */
export function useSuccessNotice(state: FormState): void {
  const notify = useContext(NoticeContext);
  const offerShare = useOfferShare();
  useEffect(() => {
    if (state.status !== 'success') return;
    notify(state.message);
    if (state.shareRecipeId) offerShare?.(state.shareRecipeId);
  }, [state, notify, offerShare]);
}

/** The function that shows a success message in the notice above the list. */
export function useNotify(): (message: string) => void {
  return useContext(NoticeContext);
}
