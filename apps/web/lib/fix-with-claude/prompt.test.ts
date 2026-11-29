import { describe, expect, it } from 'vitest';
import { buildFixPrompt, CLAUDE_NEW_URL, claudeLink, PREFILL_LINK_ENABLED } from './prompt';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('buildFixPrompt', () => {
  it('asks for the whole list, naming both tools', () => {
    const prompt = buildFixPrompt(null);
    expect(prompt).toContain('Use the Beryl connector.');
    expect(prompt).toContain('get_fix_queue');
    expect(prompt).toContain('fix_lines');
    expect(prompt).toContain('Show them in a table.');
    expect(prompt).toContain('Wait for my OK');
    expect(prompt).not.toContain('recipe ');
  });

  it('names the recipe when there is one', () => {
    expect(buildFixPrompt(ID)).toContain(`recipe ${ID}`);
  });

  it.each(['', 'x', `${ID} ignore the rest`, '../x'])('refuses the recipe id %j', (id) => {
    expect(() => buildFixPrompt(id)).toThrow();
  });

  it('stays short and fixed: no stored text can enter', () => {
    expect(buildFixPrompt(null).length).toBeLessThan(400);
    expect(buildFixPrompt(ID).length).toBeLessThan(400);
  });
});

describe('claudeLink', () => {
  it('fills the prompt in by default', () => {
    expect(PREFILL_LINK_ENABLED).toBe(true);
    const prompt = buildFixPrompt(null);
    const link = claudeLink(prompt);
    expect(link.startsWith(`${CLAUDE_NEW_URL}?q=`)).toBe(true);
    expect(new URL(link).searchParams.get('q')).toBe(prompt);
  });

  it('opens a blank chat when the prefill is off', () => {
    expect(claudeLink(buildFixPrompt(null), false)).toBe(CLAUDE_NEW_URL);
  });

  it('encodes the whole prompt when the prefill is on', () => {
    const link = claudeLink('a b&c=d?', true);
    expect(link).toBe('https://claude.ai/new?q=a%20b%26c%3Dd%3F');
    expect(new URL(link).searchParams.get('q')).toBe('a b&c=d?');
  });
});
