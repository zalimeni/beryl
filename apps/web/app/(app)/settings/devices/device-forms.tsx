'use client';

import { useActionState, useState } from 'react';
import { idle, type FormState } from '../../../../lib/forms';
import {
  DEFAULT_DEVICE_ROLE,
  DEVICE_ROLE_HINTS,
  deviceRoleLabel,
  type DeviceRole,
} from '../../../../lib/groceries/device-roles';
import { issueDevice, revokeDevice, type IssueState } from './actions';

const issueIdle: IssueState = { status: 'idle' };

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  return (
    <>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => setCopied('yes'),
            () => setCopied('failed'),
          );
        }}
      >
        Copy token
      </button>
      <span role="status">
        {copied === 'yes'
          ? 'Copied.'
          : copied === 'failed'
            ? 'Copy failed. Select the token and copy it.'
            : ''}
      </span>
    </>
  );
}

/** The role picker. Groceries is listed and selected first. */
function DeviceRoleField({ choices }: { choices: readonly DeviceRole[] }) {
  const [role, setRole] = useState<DeviceRole>(
    choices.includes(DEFAULT_DEVICE_ROLE)
      ? DEFAULT_DEVICE_ROLE
      : (choices[0] ?? DEFAULT_DEVICE_ROLE),
  );
  return (
    <div className="field">
      <label htmlFor="device-role">Role</label>
      <select
        id="device-role"
        name="role"
        value={role}
        aria-describedby="device-role-hint"
        onChange={(event) => setRole(event.target.value as DeviceRole)}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {deviceRoleLabel(choice)}
          </option>
        ))}
      </select>
      <p id="device-role-hint" className="hint">
        {DEVICE_ROLE_HINTS[role]}
      </p>
    </div>
  );
}

export function IssueDeviceForm({ roles }: { roles: readonly DeviceRole[] }) {
  const [state, action, pending] = useActionState(issueDevice, issueIdle);
  return (
    <>
      <form action={action} className="stack">
        <div className="field">
          <label htmlFor="device-name">Device name</label>
          <input
            id="device-name"
            name="name"
            type="text"
            maxLength={60}
            autoComplete="off"
            placeholder="For example, kitchen phone"
            required
          />
        </div>
        <DeviceRoleField choices={roles} />
        {state.status === 'error' ? (
          <p className="error" role="alert">
            {state.message}
          </p>
        ) : null}
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Issuing…' : 'Issue token'}
        </button>
      </form>
      {state.status === 'issued' ? (
        <div className="card device-token" role="status">
          <p>
            Token for {state.name} ({deviceRoleLabel(state.role)}). Copy it into the Shortcut now.
            It is shown only once.
          </p>
          <code className="device-token-value">{state.token}</code>
          <div className="inline">
            <CopyButton text={state.token} />
          </div>
        </div>
      ) : null}
    </>
  );
}

export function RevokeDeviceButton({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(revokeDevice, idle);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(`Revoke ${name}? Its Shortcut will stop syncing.`)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn btn-danger" disabled={pending}>
        Revoke
      </button>
      <Message state={state} />
    </form>
  );
}

function Message({ state }: { state: FormState }) {
  if (state.status === 'idle') return null;
  return (
    <p className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.message}
    </p>
  );
}
