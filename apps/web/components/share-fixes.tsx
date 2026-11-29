'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { FeedbackForm } from './feedback-button';
import { Sheet } from './ui/sheet';

// Offered once a recipe's last open fix is done (#462). "Not now" is kept per
// recipe in this browser, and so is a share, so the same recipe is not asked
// about again. Simple on purpose: another browser may ask once more.

const KEY = 'beryl:share-fixes:';

function alreadyAsked(recipeId: string): boolean {
  try {
    return window.localStorage.getItem(KEY + recipeId) !== null;
  } catch {
    return false;
  }
}

function markAsked(recipeId: string): void {
  try {
    window.localStorage.setItem(KEY + recipeId, '1');
  } catch {
    // Storage is blocked. The prompt may come again; that is fine.
  }
}

const OfferContext = createContext<((recipeId: string) => void) | null>(null);

/** Offer to share the fixes of one recipe, or null where no prompt is mounted. */
export function useOfferShare(): ((recipeId: string) => void) | null {
  return useContext(OfferContext);
}

/**
 * Holds the "Share these fixes" prompt. It sits above the list that the fixed
 * line leaves, so the prompt stays when the page refreshes.
 */
export function ShareFixesHost({ children }: { children: ReactNode }) {
  const [recipeId, setRecipeId] = useState<string | null>(null);
  const offer = useCallback((id: string) => {
    if (!alreadyAsked(id)) setRecipeId(id);
  }, []);
  const close = () => {
    if (recipeId !== null) markAsked(recipeId);
    setRecipeId(null);
  };
  return (
    <OfferContext.Provider value={offer}>
      {children}
      <Sheet open={recipeId !== null} onClose={close} title="Share these fixes?">
        <FeedbackForm
          kind="import_fixes"
          recipeId={recipeId}
          onDone={close}
          intro="Share these fixes to help improve imports? The source and your fixes to this recipe's ingredient lines are sent."
          label="Notes (optional)"
          submit="Share"
          cancel="Not now"
        />
      </Sheet>
    </OfferContext.Provider>
  );
}
