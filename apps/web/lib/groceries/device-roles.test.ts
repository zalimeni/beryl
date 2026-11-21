import { describe, expect, it } from 'vitest';
import type { MemberRole } from '../auth/access';
import {
  DEFAULT_DEVICE_ROLE,
  DEVICE_ROLES,
  deviceRoleChoices,
  deviceRoleHint,
  deviceRoleLabel,
  isDeviceRole,
  parseDeviceRole,
} from './device-roles';

describe('DEVICE_ROLES', () => {
  it('lists groceries first, never admin', () => {
    expect(DEVICE_ROLES[0]).toBe('groceries');
    expect(DEFAULT_DEVICE_ROLE).toBe('groceries');
    expect(DEVICE_ROLES).not.toContain('admin');
  });
});

describe('deviceRoleChoices', () => {
  it.each<[MemberRole, string[]]>([
    ['admin', ['groceries', 'editor']],
    ['editor', ['groceries', 'editor']],
    ['groceries', ['groceries']],
  ])('a %s may pick %j', (issuer, choices) => {
    expect(deviceRoleChoices(issuer)).toEqual(choices);
  });
});

describe('isDeviceRole', () => {
  it.each<[unknown, boolean]>([
    ['groceries', true],
    ['editor', true],
    ['admin', false],
    ['Editor', false],
    ['', false],
    [null, false],
  ])('%j: %s', (value, expected) => {
    expect(isDeviceRole(value)).toBe(expected);
  });
});

describe('parseDeviceRole', () => {
  it.each<[FormDataEntryValue | null, MemberRole, ReturnType<typeof parseDeviceRole>]>([
    ['groceries', 'admin', { ok: true, value: 'groceries' }],
    ['editor', 'admin', { ok: true, value: 'editor' }],
    ['editor', 'editor', { ok: true, value: 'editor' }],
    ['groceries', 'groceries', { ok: true, value: 'groceries' }],
    [
      'editor',
      'groceries',
      { ok: false, message: 'You cannot give a device a role above your own.' },
    ],
    ['admin', 'admin', { ok: false, message: 'Pick a role for the device.' }],
    ['owner', 'admin', { ok: false, message: 'Pick a role for the device.' }],
    [null, 'admin', { ok: false, message: 'Pick a role for the device.' }],
  ])('%j from a %s', (value, issuer, expected) => {
    expect(parseDeviceRole(value, issuer)).toEqual(expected);
  });
});

describe('deviceRoleLabel', () => {
  it.each([
    ['groceries', 'Groceries'],
    ['editor', 'Editor'],
  ] as const)('%s is %s', (role, label) => {
    expect(deviceRoleLabel(role)).toBe(label);
  });
});

describe('deviceRoleHint', () => {
  it.each<[MemberRole, string]>([
    ['groceries', 'Syncs the grocery list.'],
    ['editor', 'Syncs the grocery list and adds recipes from the share sheet.'],
    ['admin', ''],
  ])('%s', (role, hint) => {
    expect(deviceRoleHint(role)).toBe(hint);
  });
});
