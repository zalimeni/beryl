import 'server-only';
import { createClient } from '../supabase/server';

/**
 * When the signed-in person last used the Claude connector: an ISO time, or
 * null for never. Undefined when the lookup failed, so a page can say less
 * rather than say "not connected" wrongly. Logs the error code only.
 */
export async function loadConnectorLastUsed(): Promise<string | null | undefined> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('connector_status');
  if (error) {
    console.error('connector: status failed', { code: error.code });
    return undefined;
  }
  return data;
}
