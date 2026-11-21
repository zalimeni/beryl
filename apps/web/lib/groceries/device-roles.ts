// The roles a device may have, and the picker's choices. Pure.
//
// A device has a member role, picked when it is added, like a member's
// role on invite. Admin is never a device role. The database refuses a
// device role above the role of the member who adds it, and on each call
// the device acts with the lower of its role and its issuer's current
// role. These helpers only decide what the Devices page offers.

import { ROLE_LABELS, type MemberRole } from '../auth/access';

/** Device roles, in the order the picker shows them. Groceries comes first. */
export const DEVICE_ROLES = ['groceries', 'editor'] as const satisfies readonly MemberRole[];

export type DeviceRole = (typeof DEVICE_ROLES)[number];

/** The role a new device starts with in the picker. */
export const DEFAULT_DEVICE_ROLE: DeviceRole = 'groceries';

/** What each device role may do, shown beside the picker and in the list. */
export const DEVICE_ROLE_HINTS: Readonly<Record<DeviceRole, string>> = {
  groceries: 'Syncs the grocery list.',
  editor: 'Syncs the grocery list and adds recipes from the share sheet.',
};

// member_role order: a smaller rank is a higher role.
const RANK: Readonly<Record<MemberRole, number>> = { admin: 0, editor: 1, groceries: 2 };

export function isDeviceRole(value: unknown): value is DeviceRole {
  return typeof value === 'string' && (DEVICE_ROLES as readonly string[]).includes(value);
}

/** The device roles a member may pick: none above their own role. */
export function deviceRoleChoices(issuer: MemberRole): DeviceRole[] {
  return DEVICE_ROLES.filter((role) => RANK[role] >= RANK[issuer]);
}

/** The label for a device role, such as "Groceries". */
export function deviceRoleLabel(role: MemberRole): string {
  return ROLE_LABELS[role];
}

/**
 * What a device with this role may do. A stored row has a member_role;
 * the database never allows admin, so that case has no hint.
 */
export function deviceRoleHint(role: MemberRole): string {
  return isDeviceRole(role) ? DEVICE_ROLE_HINTS[role] : '';
}

export type ParsedRole = { ok: true; value: DeviceRole } | { ok: false; message: string };

/** A device role from the form, checked against what the issuer may pick. */
export function parseDeviceRole(value: FormDataEntryValue | null, issuer: MemberRole): ParsedRole {
  if (!isDeviceRole(value)) return { ok: false, message: 'Pick a role for the device.' };
  if (!deviceRoleChoices(issuer).includes(value)) {
    return { ok: false, message: 'You cannot give a device a role above your own.' };
  }
  return { ok: true, value };
}
