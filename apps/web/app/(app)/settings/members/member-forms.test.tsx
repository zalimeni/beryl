import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AddMemberForm, MemberRow } from './member-forms';

// The forms post to server actions. Markup tests never run them.
vi.mock('./actions', () => ({ addMember: vi.fn(), changeRole: vi.fn(), removeMember: vi.fn() }));

/** The role options in the markup, as [value, label]. */
function roleOptions(markup: string): [string, string][] {
  return [...markup.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [
    m[1]!,
    m[2]!,
  ]);
}

describe('member role pickers', () => {
  it.each([
    ['the add form', () => renderToStaticMarkup(<AddMemberForm />)],
    [
      'a member row',
      () =>
        renderToStaticMarkup(
          <MemberRow userId="00000000-0000-4000-8000-00000000000e" name="Test" role="editor" />,
        ),
    ],
  ])('%s offers Admin and Editor only', (_name, render) => {
    expect(roleOptions(render())).toEqual([
      ['admin', 'Admin'],
      ['editor', 'Editor'],
    ]);
  });
});
