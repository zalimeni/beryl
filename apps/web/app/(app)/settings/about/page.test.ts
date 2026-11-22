import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The About page shows the badge, the name, and the version, and no prose.
const source = readFileSync(join(__dirname, 'page.tsx'), 'utf8');

describe('the About page', () => {
  it.each(['made for Beryl', 'Family meals', 'drawn', 'credit'])(
    'has no line saying "%s"',
    (text) => {
      expect(source).not.toContain(text);
    },
  );

  it('has one paragraph: the name and the version', () => {
    expect(source.match(/<p[ >]/g)).toHaveLength(1);
    expect(source).toContain('<strong>Beryl</strong>');
    expect(source).toContain('Version ${VERSION}');
  });

  it('shows the badge', () => {
    expect(source).toContain('<LogoBadge');
  });
});
