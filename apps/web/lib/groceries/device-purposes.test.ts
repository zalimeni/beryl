import { describe, expect, it } from 'vitest';
import type { MemberRole } from '../auth/access';
import {
  DEFAULT_DEVICE_PURPOSE,
  DEVICE_PURPOSE_HINTS,
  DEVICE_PURPOSE_LABELS,
  DEVICE_PURPOSES,
  canRevokeDevice,
  isDevicePurpose,
  parseDevicePurpose,
} from './device-purposes';

describe('DEVICE_PURPOSES', () => {
  it('lists grocery sync first and starts the picker on it', () => {
    expect(DEVICE_PURPOSES).toEqual(['sync', 'capture']);
    expect(DEFAULT_DEVICE_PURPOSE).toBe('sync');
  });

  it.each([
    ['sync', 'Grocery sync', 'Syncs the grocery list. Cannot add recipes.'],
    [
      'capture',
      'Send to Beryl',
      'Adds recipes from the share sheet. Cannot sync the grocery list.',
    ],
  ] as const)('labels %s as %s', (purpose, label, hint) => {
    expect(DEVICE_PURPOSE_LABELS[purpose]).toBe(label);
    expect(DEVICE_PURPOSE_HINTS[purpose]).toBe(hint);
  });
});

describe('isDevicePurpose', () => {
  it.each([
    ['sync', true],
    ['capture', true],
    ['groceries', false],
    ['editor', false],
    ['admin', false],
    ['', false],
    [null, false],
    [1, false],
  ])('%j is a purpose: %s', (value, expected) => {
    expect(isDevicePurpose(value)).toBe(expected);
  });
});

describe('parseDevicePurpose', () => {
  it.each<[FormDataEntryValue | null, ReturnType<typeof parseDevicePurpose>]>([
    ['sync', { ok: true, value: 'sync' }],
    ['capture', { ok: true, value: 'capture' }],
    ['both', { ok: false, message: 'Pick what the device is for.' }],
    [null, { ok: false, message: 'Pick what the device is for.' }],
  ])('parses %j', (value, expected) => {
    expect(parseDevicePurpose(value)).toEqual(expected);
  });
});

describe('canRevokeDevice', () => {
  const me = '00000000-0000-4000-8000-00000000000e';
  const other = '00000000-0000-4000-8000-00000000000a';
  it.each<[MemberRole, string | null, boolean]>([
    ['admin', me, true],
    ['admin', other, true],
    ['admin', null, true],
    ['editor', me, true],
    ['editor', other, false],
    ['editor', null, false],
  ])('%s, device added by %s: %s', (role, createdBy, expected) => {
    expect(canRevokeDevice({ role, userId: me }, { created_by: createdBy })).toBe(expected);
  });
});
