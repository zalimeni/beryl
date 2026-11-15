'use client';

import type { ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

interface SubmitButtonProps {
  className?: string;
  /** The label while the form is sending. Defaults to the normal label. */
  pendingLabel?: string;
  children: ReactNode;
}

/**
 * A submit button for a plain server-action form. While the form is sending
 * it is disabled, so a second tap cannot send it twice, and it can show a
 * different label. It must sit inside the `form`. Without JavaScript it is an
 * ordinary submit button.
 */
export function SubmitButton({ className, pendingLabel, children }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
