import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MemberRole } from '../../../../lib/auth/access';
import type { GroceryDeviceRow } from '../../../../lib/groceries/types';
import { IssueDeviceForm } from './device-forms';
import { DeviceList } from './device-list';

// The forms post to server actions. Markup tests never run them.
vi.mock('./actions', () => ({ issueDevice: vi.fn(), revokeDevice: vi.fn() }));

const ADMIN = '00000000-0000-4000-8000-00000000000a';
const EDITOR = '00000000-0000-4000-8000-00000000000e';
const NOW = new Date('2026-11-21T12:00:00Z');

function device(
  id: string,
  name: string,
  purpose: GroceryDeviceRow['purpose'],
  createdBy: string | null,
  revokedAt: string | null = null,
): GroceryDeviceRow {
  return {
    id,
    name,
    purpose,
    created_by: createdBy,
    created_at: '2026-11-20T12:00:00Z',
    last_used_at: null,
    last_pull_at: null,
    last_push_at: null,
    revoked_at: revokedAt,
  };
}

const DEVICES = [
  device('70000000-0000-4000-8000-000000000001', 'Kitchen phone', 'sync', ADMIN),
  device('70000000-0000-4000-8000-000000000002', 'Share phone', 'capture', EDITOR),
  device(
    '70000000-0000-4000-8000-000000000003',
    'Old phone',
    'sync',
    EDITOR,
    '2026-11-21T10:00:00Z',
  ),
];

function render(role: MemberRole, userId: string) {
  return renderToStaticMarkup(<DeviceList devices={DEVICES} viewer={{ role, userId }} now={NOW} />);
}

/** The device names that have a Revoke button, in list order. */
function revocable(markup: string): string[] {
  return [...markup.matchAll(/<h3>([^<]*)<\/h3>(.*?)<\/li>/g)]
    .filter((match) => match[2]!.includes('>Revoke</button>'))
    .map((match) => match[1]!);
}

describe('DeviceList', () => {
  it('shows what each device is for', () => {
    const markup = render('admin', ADMIN);
    expect(markup).toContain('Used for: Grocery sync. Syncs the grocery list. Cannot add recipes.');
    expect(markup).toContain(
      'Used for: Send to Beryl. Adds recipes from the share sheet. Cannot sync the grocery list.',
    );
  });

  it.each<[MemberRole, string, string[]]>([
    ['admin', ADMIN, ['Kitchen phone', 'Share phone']],
    ['editor', EDITOR, ['Share phone']],
  ])('gives %s a Revoke button on %j only', (role, userId, expected) => {
    expect(revocable(render(role, userId))).toEqual(expected);
  });

  it('shows the empty line when there are no devices', () => {
    const markup = renderToStaticMarkup(
      <DeviceList devices={[]} viewer={{ role: 'editor', userId: EDITOR }} now={NOW} />,
    );
    expect(markup).toContain('No devices yet.');
  });
});

describe('IssueDeviceForm', () => {
  it('offers Grocery sync first and selected, then Send to Beryl', () => {
    const markup = renderToStaticMarkup(<IssueDeviceForm />);
    expect(markup).toMatch(/<label for="device-purpose">Used for<\/label>/);
    expect(markup).toMatch(/<select[^>]*name="purpose"/);
    const options = [...markup.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)<\/option>/g)].map(
      (m) => [m[1], m[3], /selected/.test(m[2]!)],
    );
    expect(options).toEqual([
      ['sync', 'Grocery sync', true],
      ['capture', 'Send to Beryl', false],
    ]);
    expect(markup).toContain('Syncs the grocery list. Cannot add recipes.');
    expect(markup).not.toMatch(/name="role"/);
  });
});
