import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./reset-actions', () => ({ resetHouseholdAction: vi.fn() }));

const { ResetSection } = await import('./reset-section');

const markup = renderToStaticMarkup(
  <ResetSection
    deleted={['2 recipes and their ingredient lines']}
    kept={['Members and their roles']}
  />,
);

describe('the reset section', () => {
  it('lists what goes and what stays', () => {
    expect(markup).toContain('2 recipes and their ingredient lines');
    expect(markup).toContain('Members and their roles');
  });

  it('asks for the word, and starts with the red submit button disabled', () => {
    expect(markup).toContain('Type RESET to confirm');
    expect(markup).toMatch(
      /<button type="submit" class="btn btn-danger" disabled="">Reset data<\/button>/,
    );
  });

  it('offers the catalog reset as an unticked box', () => {
    expect(markup).toContain('Also reset the ingredient catalog to the starter list');
    expect(markup).toMatch(/<input type="checkbox" name="resetCatalog"\/?>/);
    expect(markup).not.toMatch(/name="resetCatalog"[^>]*checked/);
  });

  it('says the Reminders list is not changed', () => {
    expect(markup).toContain('Your Reminders list is not changed.');
  });

  it('has an accessible dialog with a cancel button', () => {
    expect(markup).toMatch(/<dialog[^>]*aria-labelledby=/);
    expect(markup).toContain('Cancel');
  });
});
