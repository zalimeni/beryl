import 'server-only';
import { createRecipesClient } from '../recipes/db';
import type { Collected } from './collect';
import type { RunSource } from './format';

/** The part of a site address that is safe to show: its host name, or null. */
export function hostLabel(address: string | null): string | null {
  if (address === null) return null;
  try {
    const host = new URL(address).hostname.replace(/^www\./, '');
    return host === '' ? null : host.slice(0, 100);
  } catch {
    return null;
  }
}

/**
 * Log what an import saved, with `record_import_batch`. Best effort: the
 * recipes are saved already, so a failure here is logged by code and never
 * changes what the person sees. Nothing is sent when nothing was saved.
 */
export async function recordImport(
  run: { id: string; source: RunSource; label?: string | null },
  saved: Collected,
): Promise<void> {
  if (saved.created.length === 0 && saved.replaced.length === 0) return;
  try {
    const supabase = await createRecipesClient();
    const { error } = await supabase.rpc('record_import_batch', {
      p_run_id: run.id,
      p_source: run.source,
      // A blank label is stored as null.
      p_label: run.label ?? '',
      p_created: saved.created,
      p_replaced: saved.replaced,
    });
    if (error) console.error('record import failed', { code: error.code });
  } catch {
    console.error('record import threw');
  }
}
