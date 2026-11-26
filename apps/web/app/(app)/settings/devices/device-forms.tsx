'use client';

import { useActionState, useState } from 'react';
import { idle, type FormState } from '../../../../lib/forms';
import {
  DEFAULT_DEVICE_PURPOSE,
  DEVICE_PURPOSE_HINTS,
  DEVICE_PURPOSE_LABELS,
  DEVICE_PURPOSES,
  type DevicePurpose,
} from '../../../../lib/groceries/device-purposes';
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

/** The purpose picker. Grocery sync is listed and selected first. */
export function DevicePurposeField() {
  const [purpose, setPurpose] = useState<DevicePurpose>(DEFAULT_DEVICE_PURPOSE);
  return (
    <div className="field">
      <label htmlFor="device-purpose">Used for</label>
      <select
        id="device-purpose"
        name="purpose"
        value={purpose}
        aria-describedby="device-purpose-hint"
        onChange={(event) => setPurpose(event.target.value as DevicePurpose)}
      >
        {DEVICE_PURPOSES.map((choice) => (
          <option key={choice} value={choice}>
            {DEVICE_PURPOSE_LABELS[choice]}
          </option>
        ))}
      </select>
      <p id="device-purpose-hint" className="hint">
        {DEVICE_PURPOSE_HINTS[purpose]}
      </p>
    </div>
  );
}

export function IssueDeviceForm() {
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
        <DevicePurposeField />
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
            Token for {state.name} ({DEVICE_PURPOSE_LABELS[state.purpose]}). Copy it into the
            Shortcut now. It is shown only once.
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
        if (
          !window.confirm(`Revoke ${name}? Its token stops working at once and cannot be restored.`)
        ) {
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
