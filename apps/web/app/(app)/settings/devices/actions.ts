'use server';

import { revalidatePath } from 'next/cache';
import { requireRole } from '../../../../lib/auth/session';
import { failure, success, type FormState } from '../../../../lib/forms';
import { createGroceriesClient, describeDbError } from '../../../../lib/groceries/db';
import { parseDeviceRole, type DeviceRole } from '../../../../lib/groceries/device-roles';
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
      readonly role: DeviceRole;
      readonly token: string;
    };

/**
 * Issue a sync device. The token is made here, its hash is stored, and the
 * token goes back to the admin's browser once. It is never logged or stored.
 * RLS lets only admins insert devices; requireRole only redirects others.
 * The database also refuses a device role above the adding member's role.
 */
export async function issueDevice(_prev: IssueState, formData: FormData): Promise<IssueState> {
  const member = await requireRole(['admin']);
  const parsed = parseDeviceName(formData.get('name'));
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  const role = parseDeviceRole(formData.get('role'), member.role);
  if (!role.ok) return { status: 'error', message: role.message };

  const { token, hash } = await newDeviceToken();
  const supabase = await createGroceriesClient();
  const { error } = await supabase
    .from('grocery_devices')
    .insert({ name: parsed.value, token_hash: hash, role: role.value });
  if (error) return { status: 'error', message: describeDbError(error, 'issue device') };
  revalidatePath(PATH);
  return { status: 'issued', name: parsed.value, role: role.value, token };
}

/** Revoke a device. Its token stops working at once, and cannot be restored. */
export async function revokeDevice(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole(['admin']);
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
