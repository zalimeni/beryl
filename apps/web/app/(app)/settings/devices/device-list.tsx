import { LogoBust } from '../../../../components/ui/logo';
import type { MemberRole } from '../../../../lib/auth/access';
import {
  DEVICE_PURPOSE_HINTS,
  DEVICE_PURPOSE_LABELS,
  canRevokeDevice,
} from '../../../../lib/groceries/device-purposes';
import { formatSince } from '../../../../lib/groceries/format';
import type { GroceryDeviceRow } from '../../../../lib/groceries/types';
import { RevokeDeviceButton } from './device-forms';

/**
 * The device list. Each device shows what it is for. A revoke button shows
 * only on an active device the viewer may revoke: an admin any device, an
 * editor their own. RLS enforces the same rule.
 */
export function DeviceList(props: {
  devices: readonly GroceryDeviceRow[];
  viewer: { readonly role: MemberRole; readonly userId: string };
  now: Date;
}) {
  if (props.devices.length === 0) {
    return (
      <div className="empty">
        <LogoBust size={120} />
        <p>No devices yet.</p>
      </div>
    );
  }
  return (
    <ul className="settings-list">
      {props.devices.map((device) => {
        const used = formatSince(device.last_used_at, props.now);
        const revoked = formatSince(device.revoked_at, props.now);
        return (
          <li key={device.id} className="settings-item card">
            <h3>{device.name}</h3>
            <p>
              Used for: {DEVICE_PURPOSE_LABELS[device.purpose]}.{' '}
              {DEVICE_PURPOSE_HINTS[device.purpose]}
            </p>
            <p className="hint">
              {revoked !== null
                ? `Revoked ${revoked}.`
                : used !== null
                  ? `Last used ${used}.`
                  : 'Not used yet.'}
            </p>
            {device.revoked_at === null && canRevokeDevice(props.viewer, device) ? (
              <RevokeDeviceButton id={device.id} name={device.name} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
