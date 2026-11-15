import { describe, expect, it } from 'vitest';
import { signInLayout } from './methods';

describe('signInLayout', () => {
  it('shows Google first when it is on', () => {
    expect(signInLayout(true)).toEqual({
      showGoogle: true,
      passwordHeading: 'Or use your email and password',
    });
  });

  it('hides Google and drops "Or" when it is off', () => {
    const layout = signInLayout(false);
    expect(layout.showGoogle).toBe(false);
    expect(layout.passwordHeading).toBe('Use your email and password');
    expect(layout.passwordHeading).not.toMatch(/google|\bor\b/i);
  });
});
