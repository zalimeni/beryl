'use client';

import { useActionState } from 'react';
import { MEMBER_ROLES, ROLE_LABELS, type MemberRole } from '../../../../lib/auth/access';
import { idle, type FormState } from '../../../../lib/forms';
import { addMember, changeRole, removeMember } from './actions';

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
    <li className="member card">
      <h3>{props.name}</h3>
      <form action={roleAction} className="inline">
        <input type="hidden" name="userId" value={props.userId} />
        <label htmlFor={roleId}>Role</label>
        <select id={roleId} name="role" defaultValue={props.role}>
          <RoleOptions />
        </select>
        <button type="submit" className="btn btn-secondary" disabled={rolePending}>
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
        <button type="submit" className="btn btn-danger" disabled={removePending}>
          Remove
        </button>
      </form>
      <Message state={removeState} id={`remove-${props.userId}-message`} />
    </li>
  );
}

export function AddMemberForm() {
  const [state, action, pending] = useActionState(addMember, idle);
  return (
    <form action={action} className="stack">
      <div className="field">
        <label htmlFor="add-email">Email of their account</label>
        <input
          id="add-email"
          name="email"
          type="email"
          autoComplete="off"
          inputMode="email"
          required
        />
      </div>
      <div className="field">
        <label htmlFor="add-role">Role</label>
        <select id="add-role" name="role" defaultValue="editor">
          <RoleOptions />
        </select>
      </div>
      <div className="field">
        <label htmlFor="add-name">Name (optional)</label>
        <input id="add-name" name="displayName" type="text" maxLength={80} />
      </div>
      <Message state={state} id="add-message" />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Adding…' : 'Add member'}
      </button>
    </form>
  );
}
