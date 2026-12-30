import 'server-only';
import { createRecipesClient } from '../recipes/db';
import { validateAttentionInput, type AttentionInput } from './validate';

export type RecordResult =
  { readonly ok: true; readonly id: string } | { readonly ok: false; readonly message: string };

/**
 * Add an item to the needs-attention list. Other features call this when
 * something did not work: an import that failed, a recipe that is missing a
 * piece, a grocery item that could not be matched.
 *
 * It acts as the signed-in user, so row-level security applies and only an
 * admin or editor can add an item. Text is trimmed and shortened, never
 * refused for length. It never throws: a caller is usually already handling
 * a problem, so a second failure comes back as `{ ok: false, message }`.
 * The caller should still show its own error. Do not rely on this alone.
 *
 * Do not put secrets or tokens in `detail`. It is shown to every admin and
 * editor.
 */
export async function recordAttentionItem(input: AttentionInput): Promise<RecordResult> {
  const checked = validateAttentionInput(input);
  if (!checked.ok) return checked;

  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase
      .from('attention_items')
      .insert(checked.value)
      .select('id')
      .single();
    if (error) {
      console.error('record attention item failed', { code: error.code });
      return { ok: false, message: 'Could not add the item to the needs-attention list.' };
    }
    return { ok: true, id: data.id };
  } catch (error) {
    console.error('record attention item failed', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, message: 'Could not add the item to the needs-attention list.' };
  }
}

/**
 * Whether an open "import did not finish" item already holds this address.
 * Pass the address as stored in the item (see `safeAddress`). Throws when the
 * lookup fails, so a caller that records on a miss does not add a repeat.
 */
export async function hasOpenImportFailure(url: string): Promise<boolean> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select('id')
    .eq('kind', 'import_failed')
    .is('resolved_at', null)
    .eq('detail->>url', url)
    .limit(1);
  if (error) throw new Error('look up open import failure', { cause: error });
  return data.length > 0;
}

/**
 * Add a caption to the open "import did not finish" item for this address,
 * when the item has none. For an item made before captions were kept. The
 * caption is untrusted text and stays plain text. Throws when the database
 * refuses, so the caller can log it.
 */
export async function addCaptionToOpenFailure(url: string, caption: string): Promise<void> {
  const supabase = await createRecipesClient();
  const { data, error } = await supabase
    .from('attention_items')
    .select('id, detail')
    .eq('kind', 'import_failed')
    .is('resolved_at', null)
    .eq('detail->>url', url)
    .limit(5);
  if (error) throw new Error('look up open import failure', { cause: error });
  for (const row of data) {
    const detail = row.detail;
    if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) continue;
    if ('caption' in detail) continue;
    const { error: updateError } = await supabase
      .from('attention_items')
      .update({ detail: { ...detail, caption } })
      .eq('id', row.id);
    if (updateError) throw new Error('add caption to import failure', { cause: updateError });
  }
}
