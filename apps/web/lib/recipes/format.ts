// Small display helpers. Pure.

/** 45 -> "45 min", 60 -> "1 h", 90 -> "1 h 30 min". */
export function formatMinutes(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  if (whole < 60) return `${whole} min`;
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/**
 * Active and unattended time as one short line, for example
 * "15 min active · 1 h unattended". Returns null when neither is known.
 */
export function formatTimes(active: number | null, unattended: number | null): string | null {
  const parts: string[] = [];
  if (active !== null) parts.push(`${formatMinutes(active)} active`);
  if (unattended !== null) parts.push(`${formatMinutes(unattended)} unattended`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** A rating as text for screen readers, for example "4 out of 5". */
export function formatRating(rating: number | null): string {
  return rating === null ? 'Not rated' : `${rating} out of 5`;
}

/**
 * Text for a recipe's source link: the source name if there is one,
 * otherwise the site's host name, otherwise the web address as written.
 * Returns null when there is neither a name nor an address.
 */
export function sourceLabel(name: string | null, url: string | null): string | null {
  if (name !== null && name.trim() !== '') return name.trim();
  if (url === null || url.trim() === '') return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * True when a stored address is safe to use as a link: it parses as a web
 * address and its scheme is http or https. A `javascript:` or `data:`
 * address that reached the database some other way is shown as text, never
 * linked. It uses the same parser as the browser, so tricks such as a line
 * break inside the scheme do not get through.
 */
export function isWebAddress(value: string): boolean {
  if (value !== value.trim()) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
