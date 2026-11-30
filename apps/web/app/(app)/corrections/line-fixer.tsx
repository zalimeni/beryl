'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import type { FixFormValues } from '../../../lib/corrections/fix-reading';
import { sheetValues } from '../../../lib/corrections/line-sheet';
import type { FixFocus } from '../../../lib/nav/redirects';
import { useOfferShare } from '../../../components/share-fixes';
import { useNotify } from '../import/to-fix/notice';
import { FixLineSheet } from './fix-line-sheet';
import { saveSheetAction, setKindSheetAction, splitSheetAction } from './sheet-actions';

interface SheetProps {
  lineId: string;
  /** The line's text now. */
  text: string;
  /** The stored values, as the "Fix reading" form takes them. */
  fixValues: FixFormValues;
  open: boolean;
  onClose: () => void;
  focus?: FixFocus | null;
  onSaved?: (message: string) => void;
  /** The recipe to show the "Source data" link for, or null when it has no source. */
  sourceRecipeId?: string | null;
  /** On a "New ingredients" row: also remember the wording and match the other lines. */
  rememberWording?: boolean;
}

/** The Fix line sheet for one stored line, opened and closed by its parent. */
export function LineFixSheet({
  lineId,
  text,
  fixValues,
  open,
  onClose,
  focus = null,
  onSaved,
  sourceRecipeId = null,
  rememberWording = false,
}: SheetProps) {
  const notify = useNotify();
  const offerShare = useOfferShare();
  return (
    <FixLineSheet
      open={open}
      onClose={onClose}
      originalText={text}
      lineId={lineId}
      initial={sheetValues(fixValues, null)}
      showBuyAs
      sourceRecipeId={sourceRecipeId}
      focus={focus}
      save={(values, includeBuyAs, newIngredient) =>
        saveSheetAction({ line: lineId, values, includeBuyAs, rememberWording, newIngredient })
      }
      setKind={(kind) => setKindSheetAction({ line: lineId, kind })}
      split={(first, second) => splitSheetAction({ line: lineId, first, second })}
      onSaved={(message, shareRecipeId) => {
        onSaved?.(message);
        notify(message);
        if (shareRecipeId) offerShare?.(shareRecipeId);
      }}
    />
  );
}

/**
 * Open the sheet when a link asks for it (`?fix=`), and take `?fix=` off the
 * address when it closes, so the same link opens it again.
 */
export function useLinkedSheet(autoOpen: boolean): {
  open: boolean;
  setOpen: (open: boolean) => void;
  close: () => void;
} {
  const [open, setOpen] = useState(autoOpen);
  const router = useRouter();
  const pathname = usePathname();
  // A link that arrives later (autoOpen turns true) opens the sheet. This is
  // adjusting state while rendering, which React allows for a changed prop.
  const [previous, setPrevious] = useState(autoOpen);
  if (autoOpen !== previous) {
    setPrevious(autoOpen);
    if (autoOpen) setOpen(true);
  }
  const close = () => {
    setOpen(false);
    if (autoOpen) router.replace(pathname, { scroll: false });
  };
  return { open, setOpen, close };
}

interface LineFixerProps {
  lineId: string;
  text: string;
  fixValues: FixFormValues;
  /** The button's text. */
  label?: string;
  /** The recipe to show the "Source data" link for, or null when it has no source. */
  sourceRecipeId?: string | null;
  /** On a "New ingredients" row: also remember the wording and match the other lines. */
  rememberWording?: boolean;
}

/** The "Fix line" button of a stored line and the sheet it opens, for To fix. */
export function LineFixer({
  lineId,
  text,
  fixValues,
  label = 'Fix line',
  sourceRecipeId = null,
  rememberWording = false,
}: LineFixerProps) {
  const { open, setOpen, close } = useLinkedSheet(false);
  const [done, setDone] = useState('');
  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        {label}
      </button>
      {done ? (
        <span role="status" className="success">
          {done}
        </span>
      ) : null}
      <LineFixSheet
        lineId={lineId}
        text={text}
        fixValues={fixValues}
        open={open}
        onClose={close}
        onSaved={setDone}
        sourceRecipeId={sourceRecipeId}
        rememberWording={rememberWording}
      />
    </>
  );
}
