'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { clearDraft, draftIdToClear } from '../../../../lib/recipes/draft';

/**
 * After a successful save the editor sends the person here with a `saved`
 * flag. Clear the draft the form kept on this device, then drop the flag
 * from the address so a reload or a shared link does not carry it.
 */
export function ClearRecipeDraft({ recipeId, flag }: { recipeId: string; flag: unknown }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const draftId = draftIdToClear(flag, recipeId);
    if (draftId === undefined) return;
    try {
      // A draft left behind is offered next time, where Discard removes it.
      clearDraft(window.localStorage, draftId);
    } catch {
      // localStorage itself is blocked, so no draft was kept.
    }
    router.replace(pathname, { scroll: false });
  }, [flag, recipeId, router, pathname]);

  return null;
}
