import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getViewer } from '../../../../lib/auth/session';
import { POST } from './route';

vi.mock('../../../../lib/auth/session', () => ({ getViewer: vi.fn() }));
vi.mock('../../../../lib/import-log/progress-db', () => ({
  startRun: vi.fn(async () => ({ ok: true })),
  stopRun: vi.fn(),
  pendingLinks: vi.fn(async () => null),
}));
vi.mock('../actions', () => ({ importRecipeAction: vi.fn() }));
vi.mock('../instagram-actions', () => ({ importInstagramPostsAction: vi.fn() }));
vi.mock('../paprika-actions', () => ({
  addPaprikaPhotoAction: vi.fn(async () => ({ added: true })),
  importPaprikaBatchAction: vi.fn(),
}));

type Viewer = Awaited<ReturnType<typeof getViewer>>;

const member = (role: 'admin' | 'editor' | 'groceries') =>
  ({ kind: 'member', userId: 'u', role, displayName: null }) as unknown as Viewer;

const STOP = JSON.stringify({ op: 'stop', runId: 'x' });
const SITE = 'https://beryl.example.test';

const send = (headers: Record<string, string | null> = {}, body: BodyInit = STOP) => {
  const all: Record<string, string> = {};
  const given = {
    origin: SITE,
    host: 'beryl.example.test',
    'content-type': 'application/json',
    ...headers,
  };
  for (const [name, value] of Object.entries(given)) if (value !== null) all[name] = value;
  return POST(new Request(`${SITE}/import/step`, { method: 'POST', headers: all, body }));
};

beforeEach(() => {
  vi.mocked(getViewer).mockResolvedValue(member('editor'));
});

describe('POST /import/step', () => {
  it.each<[string, Record<string, string | null>, number]>([
    ['a matching Origin', {}, 200],
    ['no Origin', { origin: null }, 403],
    ['the Origin "null"', { origin: 'null' }, 403],
    ['another Origin', { origin: 'https://other.example.test' }, 403],
    [
      'the forwarded host',
      { host: 'internal:3000', 'x-forwarded-host': 'beryl.example.test' },
      200,
    ],
    ['another forwarded host', { 'x-forwarded-host': 'other.example.test' }, 403],
    ['another content type', { 'content-type': 'text/plain' }, 415],
    ['a declared size over the limit', { 'content-length': '1300000' }, 413],
  ])('with %s', async (_name, headers, status) => {
    const response = await send(headers);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each<[string, Viewer, number]>([
    ['signed out', { kind: 'signed-out' } as Viewer, 401],
    ['a non-member', { kind: 'non-member', userId: 'u' } as Viewer, 403],
    ['a role that cannot manage recipes', member('groceries'), 403],
    ['an admin', member('admin'), 200],
  ])('for %s', async (_name, viewer, status) => {
    vi.mocked(getViewer).mockResolvedValue(viewer);
    expect((await send()).status).toBe(status);
  });

  it.each<[string, string, number]>([
    ['bad JSON', '{', 400],
    ['no object', '7', 400],
    ['null', 'null', 400],
    ['an unknown op', JSON.stringify({ op: 'drop' }), 400],
    ['a body over the limit', JSON.stringify({ op: 'stop', pad: 'x'.repeat(1_300_000) }), 413],
  ])('with %s', async (_name, body, status) => {
    expect((await send({}, body)).status).toBe(status);
  });

  it('passes a photo form on', async () => {
    const form = new FormData();
    form.set('recipeId', 'x');
    const response = await send({ 'content-type': null }, form);
    expect(await response.json()).toEqual({ added: true });
  });
});
