import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EarlierDays } from './earlier-days';

describe('EarlierDays', () => {
  const html = renderToStaticMarkup(
    <EarlierDays
      title="Earlier this week"
      summary="Mon – Fri · 2 cooked · 2 not marked · 1 day off"
    >
      <ol>
        <li id="day-2026-11-16">Monday</li>
      </ol>
    </EarlierDays>,
  );

  it('is a closed details with the title, the count, and a Show control', () => {
    expect(html).toMatch(/^<details class="plan-earlier">/);
    expect(html).not.toContain(' open');
    expect(html).toContain('<summary');
    expect(html).toContain('Earlier this week');
    expect(html).toContain('Mon – Fri · 2 cooked · 2 not marked · 1 day off');
    expect(html).toContain('>Show<');
  });

  it('keeps the days in the page, so a link to one of them can open the row', () => {
    expect(html).toContain('id="day-2026-11-16"');
  });
});
