import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const create = vi.fn();
vi.mock('../db', () => ({ createRecipesClient: () => create() }));

const { toExisting, idsWithLineWork } = await import('./existing');
const { isEdited, needsAsk } = await import('./replace');

const T0 = '2026-11-01T10:00:00Z';
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Recipe ${id}`,
  source_name: null,
  source_url: null,
  image_path: null,
  created_at: T0,
  reviewed_at: null,
  edited_at: null,
  notes: null,
  status: 'keep' as const,
  role: 'either' as const,
  unattended_minutes: null,
  exclude_from_fixtures: false,
  tags: [],
  courses: [],
  ...over,
});

// A fake client: `corrected` ids have a parse_corrections row, `fixed` ids a fixed line.
function fakeClient(corrected: string[], fixed: string[]) {
  const answer = (table: string, ids: string[]) => ({
    in: (_column: string, group: string[]) => {
      const hits = ids.filter((id) => group.includes(id));
      const data = hits.map((id) => ({ recipe_id: id }));
      const result = Promise.resolve({ data, error: null });
      return Object.assign(result, { not: () => result });
    },
    table,
  });
  return {
    from: (table: string) => ({
      select: () => answer(table, table === 'parse_corrections' ? corrected : fixed),
    }),
  };
}

beforeEach(() => create.mockReset());

describe('idsWithLineWork', () => {
  it('finds recipes with a correction or a fixed line, and none for an empty list', async () => {
    create.mockResolvedValue(fakeClient(['a'], ['b']));
    expect([...(await idsWithLineWork(['a', 'b', 'c']))].sort()).toEqual(['a', 'b']);
    expect((await idsWithLineWork([])).size).toBe(0);
  });
});

describe('toExisting with the real rules', () => {
  it.each<[string, Record<string, unknown>, boolean, boolean, boolean]>([
    // name, row, has line work, isEdited, needsAsk
    ['a bulk import nobody opened', {}, false, false, false],
    ['saved once in the editor', { reviewed_at: T0 }, false, false, true],
    ['saved again later', { reviewed_at: '2026-11-02T10:00:00Z' }, false, true, true],
    ['a line fixed in To fix', {}, true, true, true],
    ['an unreadable time', { reviewed_at: 'garbled' }, false, true, true],
  ])('%s', async (_name, over, lineWork, edited, asks) => {
    create.mockResolvedValue(fakeClient(lineWork ? ['r1'] : [], []));
    const [existing] = await toExisting([row('r1', over) as never]);
    expect(existing).toMatchObject({ id: 'r1', hasLineWork: lineWork, createdAt: T0 });
    expect(isEdited(existing!)).toBe(edited);
    expect(needsAsk(existing!)).toBe(asks);
  });
});
