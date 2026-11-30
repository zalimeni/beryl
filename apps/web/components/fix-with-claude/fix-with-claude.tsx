'use client';

import { useState } from 'react';
import { buildFixPrompt, claudeLink } from '../../lib/fix-with-claude/prompt';
import { ConnectorStatus } from './connector-status';

type State = 'idle' | 'copied' | 'failed';

/**
 * "Fix with Claude": a link that opens Claude with a fixed prompt filled in,
 * and a "Copy prompt" button as the second way. Claude reads the open To fix
 * lines through the Beryl connector, so the prompt holds no recipe text. With
 * no `recipeId` it covers the whole To fix list. `connectorLastUsedAt` is
 * from `loadConnectorLastUsed` (null for never, undefined if unknown).
 */
export function FixWithClaude({
  recipeId = null,
  connectorLastUsedAt,
}: {
  recipeId?: string | null;
  connectorLastUsedAt?: string | null;
}) {
  const [state, setState] = useState<State>('idle');
  const prompt = buildFixPrompt(recipeId);

  async function copy() {
    try {
      // The Clipboard API is missing on an insecure page.
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(prompt);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="fix-with-claude">
      <p>
        <a
          className="btn btn-secondary"
          href={claudeLink(prompt)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Fix with Claude
        </a>{' '}
        <button type="button" className="btn btn-secondary" onClick={copy}>
          Copy prompt
        </button>
      </p>
      <ConnectorStatus lastUsedAt={connectorLastUsedAt} />
      {state === 'idle' ? null : (
        <div role="status">
          {state === 'copied' ? (
            <p>Copied. Paste it into Claude.</p>
          ) : (
            <>
              <p>Could not copy. Select this text, copy it, and paste it into Claude.</p>
              <p>
                <textarea readOnly rows={4} value={prompt} aria-label="Prompt for Claude" />
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
