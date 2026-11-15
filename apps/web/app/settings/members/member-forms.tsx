'use client';

import { useActionState } from 'react';
import { MEMBER_ROLES, ROLE_LABELS, type MemberRole } from '../../../lib/auth/access';
import { idle, type FormState } from '../../../lib/forms';
import { changeRole, inviteMember, removeMember } from './actions';

function Message({ state, id }: { state: FormState; id: string }) {
  if (state.status === 'idle') return null;
  return (
    <p id={id} className={state.status} role={state.status === 'error' ? 'alert' : 'status'}>
      {state.message}
    </p>
  );
}

function RoleOptions() {
  return MEMBER_ROLES.map((role) => (
    <option key={role} value={role}>
      {ROLE_LABELS[role]}
    </option>
  ));
}

export function MemberRow(props: { userId: string; name: string; role: MemberRole }) {
  const [roleState, roleAction, rolePending] = useActionState(changeRole, idle);
  const [removeState, removeAction, removePending] = useActionState(removeMember, idle);
  const roleId = `role-${props.userId}`;

  return (
    <li className="member">
      <h3>{props.name}</h3>
      <form action={roleAction} className="inline">
        <input type="hidden" name="userId" value={props.userId} />
        <label htmlFor={roleId}>Role</label>
        <select id={roleId} name="role" defaultValue={props.role}>
          <RoleOptions />
        </select>
        <button type="submit" disabled={rolePending}>
          Save
        </button>
      </form>
      <Message state={roleState} id={`${roleId}-message`} />
      <form
        action={removeAction}
        onSubmit={(event) => {
          if (!window.confirm(`Remove ${props.name}? They will lose access.`)) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="userId" value={props.userId} />
        <button type="submit" className="danger" disabled={removePending}>
          Remove
        </button>
      </form>
      <Message state={removeState} id={`remove-${props.userId}-message`} />
    </li>
  );
}

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteMember, idle);
  return (
    <form action={action} className="stack">
      <label htmlFor="invite-email">Email</label>
      <input
        id="invite-email"
        name="email"
        type="email"
        autoComplete="off"
        inputMode="email"
        required
      />
      <label htmlFor="invite-name">Name</label>
      <input id="invite-name" name="displayName" type="text" maxLength={80} required />
      <label htmlFor="invite-role">Role</label>
      <select id="invite-role" name="role" defaultValue="editor">
        <RoleOptions />
      </select>
      <Message state={state} id="invite-message" />
      <button type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Send invite'}
      </button>
    </form>
  );
}
