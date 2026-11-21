import type { Metadata } from 'next';
import { LogoBust } from '../../../../components/ui/logo';
import { Page } from '../../../../components/ui/page';
import { requireRole } from '../../../../lib/auth/session';
import {
  deviceRoleChoices,
  deviceRoleHint,
  deviceRoleLabel,
} from '../../../../lib/groceries/device-roles';
import { formatSince } from '../../../../lib/groceries/format';
import { loadDevices } from '../../../../lib/groceries/queries';
import '../settings.css';
import './devices.css';
import { IssueDeviceForm, RevokeDeviceButton } from './device-forms';

export const metadata: Metadata = { title: 'Devices · Beryl' };

export default async function DevicesPage() {
  // The role check is a convenience: RLS returns no devices to anyone but an
  // admin. It runs together with the query, and a redirect drops the result.
  const [member, devices] = await Promise.all([requireRole(['admin']), loadDevices()]);
  const now = new Date();

  return (
    <Page back={{ href: '/settings', label: 'Settings' }}>
      <p>
        A device token lets a Shortcut on a phone sync the grocery list. Pick its role when you
        issue it. Groceries only syncs the list. Editor also adds recipes from the share sheet.
        Issue one token for each phone. Revoke a token when a phone is lost or replaced.
      </p>
      <h2>Issue a token</h2>
      <IssueDeviceForm roles={deviceRoleChoices(member.role)} />
      <h2>Devices</h2>
      {devices.length === 0 ? (
        <div className="empty">
          <LogoBust size={120} />
          <p>No devices yet.</p>
        </div>
      ) : (
        <ul className="settings-list">
          {devices.map((device) => {
            const used = formatSince(device.last_used_at, now);
            const revoked = formatSince(device.revoked_at, now);
            return (
              <li key={device.id} className="settings-item card">
                <h3>{device.name}</h3>
                <p>
                  Role: {deviceRoleLabel(device.role)}. {deviceRoleHint(device.role)}
                </p>
                <p className="hint">
                  {revoked !== null
                    ? `Revoked ${revoked}.`
                    : used !== null
                      ? `Last synced ${used}.`
                      : 'Not used yet.'}
                </p>
                {device.revoked_at === null ? (
                  <RevokeDeviceButton id={device.id} name={device.name} />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
