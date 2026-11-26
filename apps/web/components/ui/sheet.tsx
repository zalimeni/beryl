'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import './sheet.css';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** The sheet's name, for screen readers and the heading. */
  title: string;
  children: ReactNode;
}

/**
 * A bottom sheet on a phone and a dialog on a wide screen (the CSS decides).
 * It is a modal `<dialog>`, so focus stays inside, Escape closes it, and it
 * sits above the app bar and the tab bar (see "Sticky bar" in `docs/design.md`).
 * The children are only rendered while it is open, so each opening starts fresh.
 */
export function Sheet({ open, onClose, title, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        // A press on the backdrop lands on the dialog itself, not on its content.
        if (event.target === ref.current) onClose();
      }}
    >
      {open ? (
        <div className="sheet-body">
          <h2 className="sheet-title">{title}</h2>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
