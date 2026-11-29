// Focus mode for cooking (#33) lives in the address as `?cook=1`, so a
// reload stays in focus mode. These helpers read and build that address. Pure.

export const COOK_PARAM = 'cook';

interface ParamReader {
  get(name: string): string | null;
}

/** True when the address asks for focus mode: `cook=1` and nothing else. */
export function isCookFocus(params: ParamReader | null | undefined): boolean {
  return params?.get(COOK_PARAM) === '1';
}

/**
 * The address with focus mode on or off. Other parameters and the hash are
 * kept. `search` is the query string with or without its leading `?`.
 */
export function cookFocusUrl(location: {
  pathname: string;
  search: string;
  hash?: string;
  on: boolean;
}): string {
  const params = new URLSearchParams(location.search);
  if (location.on) params.set(COOK_PARAM, '1');
  else params.delete(COOK_PARAM);
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash ?? ''}`;
}
