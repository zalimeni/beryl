/** What the Share panel shows after an action. */
export type ShareState =
  | { readonly status: 'idle' }
  | { readonly status: 'error'; readonly message: string }
  // A new link, shown once. Only the hash is stored, so it cannot be shown again.
  | { readonly status: 'link'; readonly url: string }
  | { readonly status: 'stopped' };

export const shareIdle: ShareState = { status: 'idle' };

/** Which link-sharing controls to show. Pure, so it can be tested. */
export function shareView(
  shared: boolean,
  state: ShareState,
): 'new-link' | 'shared' | 'not-shared' {
  if (state.status === 'link') return 'new-link';
  if (state.status === 'stopped') return 'not-shared';
  return shared ? 'shared' : 'not-shared';
}
