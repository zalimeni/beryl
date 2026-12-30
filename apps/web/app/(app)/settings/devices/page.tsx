import type { Metadata } from 'next';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import { DEVICE_MANAGER_ROLES } from '../../../../lib/groceries/device-purposes';
import { loadDevices } from '../../../../lib/groceries/queries';
import '../settings.css';
import './devices.css';
import { IssueDeviceForm } from './device-forms';
import { DeviceList } from './device-list';
export const unstable_dynamicStaleTime = 0;

export const metadata: Metadata = { title: 'Devices · Beryl' };

export default async function DevicesPage() {
  // The role check is a convenience: RLS returns every device to an admin,
  // only their own to an editor, and none to anyone else. It runs together
  // with the query, and a redirect drops the result.
  const [member, devices] = await Promise.all([requireRole(DEVICE_MANAGER_ROLES), loadDevices()]);

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>
        A device token lets a Shortcut on a phone reach Beryl. Pick what it is for when you issue
        it. Grocery sync only syncs the grocery list. Add recipes only adds recipes from the share
        sheet. To change it, revoke the token and issue a new one. Issue one token for each phone.
        Revoke a token when a phone is lost or replaced. Revoking removes the device for good.
      </p>
      {member.role === 'admin' ? null : (
        <p className="hint">You see the devices you added. An admin sees every device.</p>
      )}
      <h2>Issue a token</h2>
      <IssueDeviceForm />
      <h2>Devices</h2>
      <DeviceList devices={devices} viewer={member} now={new Date()} />
    </Page>
  );
}
