import { describe, expect, it } from 'vitest';
import { FILES, pathIn, type FileName } from './files';

describe('pathIn', () => {
  it('gives a path inside the folder for a known name', () => {
    expect(pathIn('/tmp/fixtures', FILES.tune)).toBe('/tmp/fixtures/corrections-tune.json');
  });

  it.each(['../escape.json', 'dev.json', '/etc/passwd'])('refuses %s', (name) => {
    expect(() => pathIn('/tmp/fixtures', name as FileName)).toThrow();
  });
});
