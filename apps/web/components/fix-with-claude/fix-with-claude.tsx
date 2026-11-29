'use client';

import { useState } from 'react';
import { buildFixPrompt, claudeLink } from '../../lib/fix-with-claude/prompt';

type State = 'idle' | 'copied' | 'failed';

/**
 * "Fix with Claude": copies a fixed prompt, then offers a link that opens
 * Claude. Claude reads the open To fix lines through the Beryl connector, so
 * the prompt holds no recipe text. With no `recipeId` it covers the whole
 * To fix list.
 */
export function FixWithClaude({ recipeId = null }: { recipeId?: string | null }) {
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
        <button type="button" className="btn btn-secondary" onClick={copy}>
          Fix with Claude
        </button>
      </p>
      {state === 'idle' ? (
        <p className="hint">Needs the Beryl connector in Claude.</p>
      ) : (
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
          <p>
            <a href={claudeLink(prompt)} target="_blank" rel="noopener noreferrer">
              Open Claude
            </a>
          </p>
        </div>
      )}
    </div>
  );
}
