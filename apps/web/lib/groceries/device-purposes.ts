// What a device token may do, and the picker's choices. Pure.
//
// A device has a purpose, picked when it is added and never changed:
// sync (grocery sync only) or capture (Send to Beryl only). No token does
// both. The database enforces the purpose on every call; these helpers
// only decide what the Devices page offers and shows.

import type { MemberRole } from '../auth/access';
import type { Database } from '../supabase/database.types';

export type DevicePurpose = Database['public']['Enums']['device_purpose'];

/** Every purpose, in the order the picker shows them. Grocery sync comes first. */
export const DEVICE_PURPOSES = ['sync', 'capture'] as const satisfies readonly DevicePurpose[];

// Fails to compile if the database enum gains a purpose this list lacks.
type UnlistedPurpose = Exclude<DevicePurpose, (typeof DEVICE_PURPOSES)[number]>;
export const ALL_PURPOSES_LISTED: [UnlistedPurpose] extends [never] ? true : false = true;

/**
 * Who may open the Devices page and add devices (owner decision, 21 Nov):
 * admins and editors. An editor sees and revokes only their own devices.
 */
export const DEVICE_MANAGER_ROLES = ['admin', 'editor'] as const satisfies readonly MemberRole[];

export function isDeviceManager(role: MemberRole): boolean {
  return (DEVICE_MANAGER_ROLES as readonly MemberRole[]).includes(role);
}

/** The purpose a new device starts with in the picker. */
export const DEFAULT_DEVICE_PURPOSE: DevicePurpose = 'sync';

export const DEVICE_PURPOSE_LABELS: Readonly<Record<DevicePurpose, string>> = {
  sync: 'Grocery sync',
  capture: 'Send to Beryl',
};

/** What each purpose may do, shown beside the picker and in the list. */
export const DEVICE_PURPOSE_HINTS: Readonly<Record<DevicePurpose, string>> = {
  sync: 'Syncs the grocery list. Cannot add recipes.',
  capture: 'Adds recipes from the share sheet. Cannot sync the grocery list.',
};

export function isDevicePurpose(value: unknown): value is DevicePurpose {
  return typeof value === 'string' && (DEVICE_PURPOSES as readonly string[]).includes(value);
}

export type ParsedPurpose = { ok: true; value: DevicePurpose } | { ok: false; message: string };

/** A device purpose from the form. */
export function parseDevicePurpose(value: FormDataEntryValue | null): ParsedPurpose {
  if (!isDevicePurpose(value)) return { ok: false, message: 'Pick what the device is for.' };
  return { ok: true, value };
}

/**
 * Whether the viewer may revoke a device: an admin may revoke any device,
 * an editor only a device that editor added. RLS enforces the same rule.
 */
export function canRevokeDevice(
  viewer: { readonly role: MemberRole; readonly userId: string },
  device: { readonly created_by: string | null },
): boolean {
  return viewer.role === 'admin' || device.created_by === viewer.userId;
}
