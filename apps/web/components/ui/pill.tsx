import type { ReactNode } from 'react';
import { ROLE_LABELS, STATUS_LABELS } from '../../lib/recipes/options';
import type { RecipeRole, RecipeStatus } from '../../lib/supabase/types/recipes';

export type PillTone = 'keep' | 'to-try' | 'retired' | 'plain';

/** A small rounded label. It always carries text, so colour is never the only cue. */
export function Pill({ tone = 'plain', children }: { tone?: PillTone; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

const STATUS_TONES: Readonly<Record<RecipeStatus, PillTone>> = {
  keep: 'keep',
  to_try: 'to-try',
  retired: 'retired',
};

/** A recipe's status: Keep, To try, or Retired. */
export function StatusPill({ status }: { status: RecipeStatus }) {
  return <Pill tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Pill>;
}

/** A recipe's role: Prep, Quick, or Either. */
export function RolePill({ role }: { role: RecipeRole }) {
  return <Pill>{ROLE_LABELS[role]}</Pill>;
}
