import { describe, expect, it } from 'vitest';
import { parseForm } from './validate';

const uuid = '00000000-0000-4000-8000-000000000001';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe('parseForm invite', () => {
  it('normalizes a valid invite', () => {
    expect(
      parseForm(
        'invite',
        form({ email: '  Person@Example.COM ', displayName: ' Test Name ', role: 'editor' }),
      ),
    ).toEqual({
      ok: true,
      data: { email: 'person@example.com', displayName: 'Test Name', role: 'editor' },
    });
  });

  it.each([
    [{ email: 'not-an-email', displayName: 'Test Name', role: 'editor' }, ['email']],
    [{ email: '', displayName: 'Test Name', role: 'editor' }, ['email']],
    [{ email: `${'a'.repeat(250)}@x.io`, displayName: 'Test Name', role: 'editor' }, ['email']],
    [{ email: 'a@example.com', displayName: '   ', role: 'editor' }, ['displayName']],
    [{ email: 'a@example.com', displayName: 'x'.repeat(81), role: 'editor' }, ['displayName']],
    [{ email: 'a@example.com', displayName: 'Test Name', role: 'owner' }, ['role']],
    [{ email: 'a@example.com', displayName: 'Test Name' }, ['role']],
    [{}, ['email', 'displayName', 'role']],
  ])('rejects %j', (values, fields) => {
    expect(parseForm('invite', form(values as Record<string, string>))).toEqual({
      ok: false,
      fields,
    });
  });

  it('rejects a file where text is expected', () => {
    const data = form({ displayName: 'Test Name', role: 'editor' });
    data.set('email', new Blob(['a@example.com']), 'email.txt');
    expect(parseForm('invite', data)).toEqual({ ok: false, fields: ['email'] });
  });

  it('never echoes input in the result', () => {
    const marker = 'secret-marker@@';
    const result = parseForm(
      'invite',
      form({ email: marker, displayName: 'Test Name', role: 'x' }),
    );
    expect(JSON.stringify(result)).not.toContain(marker);
  });
});

describe('parseForm changeRole and removeMember', () => {
  it('accepts a uuid and a role', () => {
    expect(parseForm('changeRole', { userId: uuid, role: 'groceries' })).toEqual({
      ok: true,
      data: { userId: uuid, role: 'groceries' },
    });
  });

  it.each(['', 'abc', `${uuid}x`, "1' or '1'='1"])('rejects user id %j', (userId) => {
    expect(parseForm('removeMember', { userId })).toEqual({ ok: false, fields: ['userId'] });
  });
});

describe('parseForm verifyCode', () => {
  it.each([
    ['123456', '123456'],
    [' 123 456 ', '123456'],
    ['1234567890', '1234567890'],
  ])('accepts code %j', (code, expected) => {
    expect(parseForm('verifyCode', { email: 'a@example.com', code })).toEqual({
      ok: true,
      data: { email: 'a@example.com', code: expected },
    });
  });

  it.each(['12345', '12345678901', 'abcdef', '12345a', ''])('rejects code %j', (code) => {
    expect(parseForm('verifyCode', { email: 'a@example.com', code })).toEqual({
      ok: false,
      fields: ['code'],
    });
  });
});

describe('parseForm confirm', () => {
  it.each(['email', 'magiclink', 'invite'])('accepts type %s', (type) => {
    expect(parseForm('confirm', { tokenHash: 'abc', type })).toEqual({
      ok: true,
      data: { tokenHash: 'abc', type },
    });
  });

  it.each(['recovery', 'signup', 'email_change', ''])('rejects type %j', (type) => {
    expect(parseForm('confirm', { tokenHash: 'abc', type })).toEqual({
      ok: false,
      fields: ['type'],
    });
  });

  it('rejects a missing token hash', () => {
    expect(parseForm('confirm', { type: 'email' })).toEqual({ ok: false, fields: ['tokenHash'] });
  });
});
