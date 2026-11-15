import type { AriaRole, ReactNode } from 'react';

/**
 * A quiet note for something to check. It uses a hairline border and a
 * caution-coloured edge, never an alarm colour: ordinary flags are not errors.
 */
export function Notice({ role, children }: { role?: AriaRole; children: ReactNode }) {
  return (
    <div className="notice" role={role}>
      {children}
    </div>
  );
}
