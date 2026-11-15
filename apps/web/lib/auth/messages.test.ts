import { describe, expect, it } from 'vitest';
import {
  describeChangePasswordError,
  describeMemberError,
  describePasswordSignInError,
  signInNoticeText,
  WRONG_CREDENTIALS,
} from './messages';

describe('signInNoticeText', () => {
  it.each(['no-account', 'google', 'disabled', ['disabled', 'x']])('has text for %j', (flag) => {
    expect(signInNoticeText(flag)).toEqual(expect.any(String));
  });

  it.each([undefined, '', 'other', '<script>', 'toString', '__proto__', 42, []])(
    'has no text for %j',
    (flag) => {
      expect(signInNoticeText(flag)).toBeNull();
    },
  );
});

describe('describePasswordSignInError', () => {
  // These must read the same, so the form does not reveal whether the
  // account exists, has a password, or has a confirmed email.
  it.each(['invalid_credentials', 'email_not_confirmed', 'user_not_found', 'user_banned'])(
    'gives %s the generic message',
    (code) => {
      expect(describePasswordSignInError(code)).toEqual({
        message: WRONG_CREDENTIALS,
        expected: true,
      });
    },
  );

  it('asks the person to wait when rate limited', () => {
    expect(describePasswordSignInError('over_request_rate_limit')).toEqual({
      message: expect.stringContaining('Wait'),
      expected: true,
    });
  });

  it.each([undefined, 'unexpected_failure'])('flags %s as unexpected', (code) => {
    expect(describePasswordSignInError(code)).toEqual({
      message: 'Could not sign in. Try again.',
      expected: false,
    });
  });
});

describe('describeChangePasswordError', () => {
  it.each([
    ['same_password', 'current password'],
    ['weak_password', 'stronger'],
    ['reauthentication_needed', 'sign in again'],
    ['reauth_nonce_missing', 'sign in again'],
    ['session_not_found', 'Sign in again'],
  ])('explains %s', (code, text) => {
    expect(describeChangePasswordError(code)).toEqual({
      message: expect.stringContaining(text),
      expected: true,
    });
  });

  it.each([undefined, 'unexpected_failure'])('flags %s as unexpected', (code) => {
    expect(describeChangePasswordError(code).expected).toBe(false);
  });
});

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
