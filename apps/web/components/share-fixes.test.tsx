import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/recipes' }));
vi.mock('../app/(app)/settings/feedback/actions', () => ({ sendFeedback: vi.fn() }));

import { ShareFixesHost } from './share-fixes';

describe('ShareFixesHost', () => {
  const markup = renderToStaticMarkup(
    <ShareFixesHost>
      <p>list</p>
    </ShareFixesHost>,
  );

  it('shows its children and keeps the prompt closed until offered', () => {
    expect(markup).toContain('<p>list</p>');
    expect(markup).toContain('aria-label="Share these fixes?"');
    expect(markup).not.toContain('<textarea');
  });
});
