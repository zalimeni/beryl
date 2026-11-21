'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { clearDraft, deletedDraftId } from '../../../lib/recipes/draft';

/**
 * After a successful delete the list page gets a `deleted` flag holding the
 * recipe's id. Clear that recipe's draft from this device, then drop the flag
 * from the address so a reload or a shared link does not carry it.
 */
export function ClearDeletedDraft({ flag }: { flag: unknown }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const id = deletedDraftId(flag);
    if (id === undefined) return;
    try {
      clearDraft(window.localStorage, id);
    } catch {
      // localStorage itself is blocked, so no draft was kept.
    }
    router.replace(pathname, { scroll: false });
  }, [flag, router, pathname]);

  return null;
}
