import { describe, expect, it } from 'vitest';
import { KIND_HELP } from './help';
import { PLAN_SLOTS, SLOT_LABELS } from './options';

const entries = Object.entries(KIND_HELP) as [
  keyof typeof KIND_HELP,
  NonNullable<(typeof KIND_HELP)[keyof typeof KIND_HELP]>,
][];

describe('KIND_HELP', () => {
  it('covers prep sessions, leftovers, and frozen meals, not weeknight meals', () => {
    expect(Object.keys(KIND_HELP).sort()).toEqual(['frozen', 'leftovers', 'prep_session']);
    for (const slot of Object.keys(KIND_HELP)) expect(PLAN_SLOTS).toContain(slot);
  });

  it.each(entries)('%s says how it counts and that nothing links it', (_slot, help) => {
    const text = help.sheet.join(' ');
    expect(text).toContain('counts as one planned meal');
    expect(text).toContain('counts as a cook of that recipe');
    expect(text).toMatch(/does not link/);
  });

  it.each(entries)('%s has plain labels and text', (slot, help) => {
    const all = [help.hint, help.buttonLabel, ...help.sheet];
    for (const line of all) {
      expect(line).not.toMatch(/!|\b[Ii]\b|\bme\b|n't|'s\b/);
    }
    expect(help.buttonLabel.toLowerCase()).toContain(
      SLOT_LABELS[slot].split(' ')[0]!.toLowerCase(),
    );
    expect(help.hint.length).toBeLessThan(60);
  });

  it('uses at most one voice line across all the help', () => {
    const voiced = entries
      .flatMap(([, help]) => help.sheet)
      .filter((l) => l.startsWith('Waste not'));
    expect(voiced).toHaveLength(1);
  });
});
