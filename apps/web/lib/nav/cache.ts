// How long the browser keeps a visited page's data (#533). Read by
// next.config.ts, so it must import nothing.

/**
 * A page shown again within this time is drawn from the client cache, with no
 * request and no loading frame. It is also the longest that a change made
 * elsewhere (another member, a phone, the connector) can stay unseen while the
 * app stays open. A change made in the app clears the cache at once.
 */
export const CLIENT_CACHE_SECONDS = 180;
