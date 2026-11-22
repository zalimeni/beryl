'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { failure, success, type FormState } from '../../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../../lib/groceries/db';
import {
  DEVICE_MANAGER_ROLES,
  parseDevicePurpose,
  type DevicePurpose,
} from '../../../../lib/groceries/device-purposes';
import { newDeviceToken } from '../../../../lib/groceries/tokens';
import { parseDeviceName, parseId } from '../../../../lib/groceries/validate';

const PATH = '/settings/devices';

/** The result of issuing a device. The token is here once, and nowhere else. */
export type IssueState =
  | { readonly status: 'idle' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'issued';
      readonly name: string;
      readonly purpose: DevicePurpose;
      readonly token: string;
    };

/**
 * Issue a device. The token is made here, its hash is stored, and the token
 * goes back to the member's browser once. It is never logged or stored. RLS
 * lets admins and editors insert devices, as themselves; requireRole only
 * redirects others.
 */
export async function issueDevice(_prev: IssueState, formData: FormData): Promise<IssueState> {
  await requireRole(DEVICE_MANAGER_ROLES);
  const parsed = parseDeviceName(formData.get('name'));
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  const purpose = parseDevicePurpose(formData.get('purpose'));
  if (!purpose.ok) return { status: 'error', message: purpose.message };

  const { token, hash } = await newDeviceToken();
  const supabase = await createGroceriesClient();
  const { error } = await supabase
    .from('grocery_devices')
    .insert({ name: parsed.value, token_hash: hash, purpose: purpose.value });
  if (error) return { status: 'error', message: describeDbError(error, 'issue device') };
  revalidatePath(PATH);
  return { status: 'issued', name: parsed.value, purpose: purpose.value, token };
}

/**
 * Revoke a device. Its token stops working at once, and cannot be restored.
 * RLS lets an admin revoke any device and an editor only their own, so an
 * editor who sends another id finds no device.
 */
export async function revokeDevice(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(DEVICE_MANAGER_ROLES);
  const id = parseId(formData.get('id'));
  if (id === null) return failure('That device was not found.');

  const supabase = await createGroceriesClient();
  const { data, error } = await supabase
    .from('grocery_devices')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .is('revoked_at', null)
    .select('id');
  if (error) return failure(describeDbError(error, 'revoke device'));
  if (data.length === 0) return failure('That device was not found, or it is already revoked.');
  revalidatePath(PATH);
  return success('Device revoked.');
}
