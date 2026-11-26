/**
 * sessionStorage, guarded. Storage can be missing (server render), blocked
 * (private modes, strict settings), or full, and each of those throws. A
 * failure here only means the cook's ticks and timers are not kept.
 */

export function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Not kept. The page still works for as long as it is open.
  }
}

export function removeSession(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

export const stepsKey = (recipeId: string) => `beryl:steps:${recipeId}`;
export const timersKey = (recipeId: string) => `beryl:timers:${recipeId}`;
