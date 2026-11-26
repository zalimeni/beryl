import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StepList } from './cook-steps';

const steps = [
  'Chop the onion.',
  'Simmer for 20 minutes.',
  'Bake 25-30 mins, then rest 5 minutes.',
];
const noop = () => undefined;

describe('StepList', () => {
  it('gives each step a toggle button, unpressed at first', () => {
    const markup = renderToStaticMarkup(
      <StepList steps={steps} done={[]} onToggle={noop} onTimer={noop} />,
    );
    for (const n of [1, 2, 3]) {
      expect(markup).toMatch(new RegExp(`aria-pressed="false"[^>]*aria-label="Step ${n} done"`));
    }
    expect(markup).not.toContain('step-done');
  });

  it('shows a tick and dims a done step', () => {
    const markup = renderToStaticMarkup(
      <StepList steps={steps} done={[1]} onToggle={noop} onTimer={noop} />,
    );
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(markup).toContain('class="step-done"');
    expect(markup).toContain('<svg');
  });

  it.each([
    [0, 0],
    [1, 1],
    [2, 2],
  ])('step %i has %i timer buttons', (index, count) => {
    const markup = renderToStaticMarkup(
      <StepList steps={[steps[index]!]} done={[]} onToggle={noop} onTimer={noop} />,
    );
    expect(markup.match(/timer-chip/g)?.length ?? 0).toBe(count);
  });

  it('labels a timer button with the lower bound of a range', () => {
    const markup = renderToStaticMarkup(
      <StepList steps={[steps[2]!]} done={[]} onToggle={noop} onTimer={noop} />,
    );
    expect(markup).toContain('Timer 25 min');
    expect(markup).toContain('Timer 5 min');
  });
});
