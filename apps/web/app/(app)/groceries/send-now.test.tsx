import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SendNow } from './send-now';

// Server render: there is no navigator.share, so the desktop button shows.
describe('SendNow', () => {
  it.each([
    ['lines pending', '{"ids":["a"],"items":[]}', 1, 0, false],
    ['nothing pending', '{"ids":[],"items":[]}', 0, 0, true],
    ['no text', null, 0, 0, true],
    ['text but a zero count', '{}', 0, 0, true],
  ])('%s', (_name, text, count, rest, disabled) => {
    const markup = renderToStaticMarkup(<SendNow text={text} count={count} rest={rest} />);
    expect(markup).toContain(`aria-disabled="${disabled}"`);
    expect(markup).toContain('Copy for Shortcut');
    expect(markup.includes('Nothing is waiting to send.')).toBe(disabled);
    expect(markup).not.toContain('href=');
  });

  it.each([
    [0, false, ''],
    [1, true, '1 more line is waiting'],
    [5, true, '5 more lines are waiting'],
  ])('rest %i', (rest, shown, words) => {
    const markup = renderToStaticMarkup(<SendNow text="{}" count={100} rest={rest} />);
    expect(markup.includes('more line')).toBe(shown);
    if (shown) expect(markup).toContain(words);
  });
});
