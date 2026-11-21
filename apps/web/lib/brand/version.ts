// The version the About page shows. Pure, so it is unit tested.
// `next.config.ts` calls it at build time with Vercel's commit variable.

/** Characters of the commit hash to show. */
export const SHORT_SHA_LENGTH = 7;

/**
 * The first 7 characters of a commit hash, or an empty string when the value
 * is unset or is not a hash (a local build has none). An empty version means
 * the About page shows no version line.
 */
export function appVersion(commitSha: string | undefined): string {
  const sha = (commitSha ?? '').trim();
  return /^[0-9a-f]{7,64}$/i.test(sha) ? sha.slice(0, SHORT_SHA_LENGTH).toLowerCase() : '';
}
