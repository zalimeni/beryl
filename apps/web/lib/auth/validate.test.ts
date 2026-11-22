import { describe, expect, it } from 'vitest';
import { parseForm } from './validate';

const uuid = '00000000-0000-4000-8000-000000000001';

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe('parseForm addMember', () => {
  it('normalizes a valid entry', () => {
    expect(
      parseForm(
        'addMember',
        form({ email: '  Person@Example.COM ', displayName: ' Test Name ', role: 'editor' }),
      ),
    ).toEqual({
      ok: true,
      data: { email: 'person@example.com', displayName: 'Test Name', role: 'editor' },
    });
  });

  it.each<Record<string, string>>([{}, { displayName: '' }, { displayName: '   ' }])(
    'treats a missing or blank name as none (%j)',
    (extra) => {
      expect(
        parseForm('addMember', form({ email: 'a@example.com', role: 'admin', ...extra })),
      ).toEqual({
        ok: true,
        data: { email: 'a@example.com', displayName: null, role: 'admin' },
      });
    },
  );

  it.each([
    [{ email: 'not-an-email', role: 'editor' }, ['email']],
    [{ email: '', role: 'editor' }, ['email']],
    [{ email: `${'a'.repeat(250)}@x.io`, role: 'editor' }, ['email']],
    [{ email: 'a@example.com', displayName: 'x'.repeat(81), role: 'editor' }, ['displayName']],
    [{ email: 'a@example.com', role: 'owner' }, ['role']],
    [{ email: 'a@example.com', role: 'groceries' }, ['role']],
    [{ email: 'a@example.com' }, ['role']],
    [{}, ['email', 'role']],
  ])('rejects %j', (values, fields) => {
    expect(parseForm('addMember', form(values as Record<string, string>))).toEqual({
      ok: false,
      fields,
    });
  });

  it('rejects a file where text is expected', () => {
    const data = form({ role: 'editor' });
    data.set('email', new Blob(['a@example.com']), 'email.txt');
    expect(parseForm('addMember', data)).toEqual({ ok: false, fields: ['email'] });
  });

  it('never echoes input in the result', () => {
    const marker = 'secret-marker@@';
    const result = parseForm('addMember', form({ email: marker, role: 'x' }));
    expect(JSON.stringify(result)).not.toContain(marker);
  });
});

describe('parseForm signInPassword', () => {
  it('normalizes the email and keeps the password exactly', () => {
    expect(
      parseForm('signInPassword', { email: ' A@Example.com ', password: '  spaced pass  ' }),
    ).toEqual({ ok: true, data: { email: 'a@example.com', password: '  spaced pass  ' } });
  });

  it.each([
    [{ email: 'a@example.com', password: '' }, ['password']],
    [{ email: 'a@example.com', password: 'x'.repeat(1025) }, ['password']],
    [{ email: 'nope', password: 'whatever' }, ['email']],
    [{}, ['email', 'password']],
  ])('rejects %j', (values, fields) => {
    expect(parseForm('signInPassword', values)).toEqual({ ok: false, fields });
  });

  it('never echoes the password', () => {
    const result = parseForm('signInPassword', { email: 'nope', password: 'hunter2-marker' });
    expect(JSON.stringify(result)).not.toContain('hunter2-marker');
  });
});

describe('parseForm changePassword', () => {
  it.each(['eight888', 'a'.repeat(72), 'é'.repeat(36), 'with spaces  '])(
    'accepts %j when both fields match',
    (password) => {
      expect(parseForm('changePassword', { password, confirm: password })).toEqual({
        ok: true,
        data: { password, confirm: password },
      });
    },
  );

  it.each([
    ['too short', 'seven77', ['password']],
    ['over 72 bytes', 'a'.repeat(73), ['password']],
    ['over 72 bytes in multibyte characters', 'é'.repeat(37), ['password']],
  ])('rejects a password that is %s', (_name, password, fields) => {
    expect(parseForm('changePassword', { password, confirm: password })).toEqual({
      ok: false,
      fields,
    });
  });

  it('rejects a confirmation that does not match', () => {
    expect(
      parseForm('changePassword', { password: 'long enough', confirm: 'long enougH' }),
    ).toEqual({ ok: false, fields: ['confirm'] });
  });

  it('rejects a missing confirmation', () => {
    expect(parseForm('changePassword', { password: 'long enough' })).toMatchObject({
      ok: false,
    });
  });
});

describe('parseForm changeRole and removeMember', () => {
  it('accepts a uuid and a role', () => {
    expect(parseForm('changeRole', { userId: uuid, role: 'editor' })).toEqual({
      ok: true,
      data: { userId: uuid, role: 'editor' },
    });
  });

  it('rejects the old groceries role', () => {
    expect(parseForm('changeRole', { userId: uuid, role: 'groceries' })).toEqual({
      ok: false,
      fields: ['role'],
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
  it.each(['email', 'magiclink'])('accepts type %s', (type) => {
    expect(parseForm('confirm', { tokenHash: 'abc', type })).toEqual({
      ok: true,
      data: { tokenHash: 'abc', type },
    });
  });

  it.each(['invite', 'recovery', 'signup', 'email_change', ''])('rejects type %j', (type) => {
    expect(parseForm('confirm', { tokenHash: 'abc', type })).toEqual({
      ok: false,
      fields: ['type'],
    });
  });

  it('rejects a missing token hash', () => {
    expect(parseForm('confirm', { type: 'email' })).toEqual({ ok: false, fields: ['tokenHash'] });
  });
});
