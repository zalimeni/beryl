import { describe, expect, it } from 'vitest';
import { describeMemberError } from './messages';

describe('describeMemberError', () => {
  it.each([
    ['P0001', 'cannot remove or demote the last admin', 'last admin'],
    ['42501', 'only admins can add members', 'Only admins'],
    ['P0001', 'no account has that email', 'Create the account'],
    ['P0001', 'that account has not confirmed its email', 'not confirmed'],
    ['23505', 'that account is already a member', 'already a member'],
    ['P0001', 'anonymous accounts cannot be members', 'anonymous'],
    ['P0001', 'more than one account has that email', 'More than one'],
    ['22023', 'enter an email address', 'Enter an email'],
    ['22023', 'choose a role', 'Choose a role'],
    ['42501', 'permission denied for function add_member_by_email', 'permission'],
    ['23514', 'new row violates check constraint', '80 characters'],
  ])('maps %s %j', (code, message, text) => {
    expect(describeMemberError({ code, message })).toEqual({
      message: expect.stringContaining(text),
      expected: true,
    });
  });

  it('flags anything else as unexpected without echoing it', () => {
    const result = describeMemberError({ code: 'XX000', message: 'internal detail marker' });
    expect(result).toEqual({ message: 'Something went wrong. Try again.', expected: false });
  });
});
