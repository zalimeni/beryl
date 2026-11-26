'use client';

import { useMemo, useState } from 'react';
import { FixLineSheet } from '../corrections/fix-line-sheet';
import { parseSheet } from '../../../lib/corrections/line-sheet';
import { editorLines, sheetValuesFromText } from '../../../lib/recipes/editor-lines';
import { useTextareaText } from './buy-as-lines';

interface LineFixesProps {
  /** The id of the ingredients textarea this control follows. */
  textareaId: string;
  /** The ingredients text the form starts with, for the first render. */
  initialText: string;
}

/** Put new text in the textarea the way typing does, so the draft and the other controls follow. */
function writeText(textareaId: string, next: string): void {
  const el = document.getElementById(textareaId);
  if (!(el instanceof HTMLTextAreaElement)) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  setter?.call(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * "Fix a line" for the recipe editor: each ingredient line has a "Fix" button
 * that opens the same Fix line sheet as To fix. Saving rewrites that line of
 * the text from the fields. Nothing is stored until the recipe is saved.
 */
export function LineFixes({ textareaId, initialText }: LineFixesProps) {
  const text = useTextareaText(textareaId, initialText);
  const lines = useMemo(() => editorLines(text), [text]);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [done, setDone] = useState('');
  const open = lines.find((line) => line.index === openIndex) ?? null;

  const replaceLine = (index: number, parts: string[]) => {
    const all =
      (document.getElementById(textareaId) as HTMLTextAreaElement | null)?.value?.split('\n') ??
      text.split('\n');
    all.splice(index, 1, ...parts);
    writeText(textareaId, all.join('\n'));
  };

  return (
    <div className="field line-fixes">
      <details>
        <summary>Fix a line</summary>
        {lines.length === 0 ? (
          <p className="hint">Add ingredient lines first.</p>
        ) : (
          <ul className="buy-as-list" role="list">
            {lines.map((line) => (
              <li key={`${line.index}-${line.text}`} className="line-fix-row">
                <span className="line-fix-text">
                  {line.text}
                  {line.needsCheck ? <span className="hint"> Needs a check.</span> : null}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-label={`Fix line: ${line.text}`}
                  onClick={() => setOpenIndex(line.index)}
                >
                  Fix
                </button>
              </li>
            ))}
          </ul>
        )}
      </details>
      {done ? (
        <p role="status" className="success">
          {done}
        </p>
      ) : null}
      {open ? (
        <FixLineSheet
          open
          onClose={() => setOpenIndex(null)}
          originalText={open.text}
          lineId={null}
          initial={sheetValuesFromText(open.text)}
          showBuyAs={false}
          save={async (values) => {
            const parsed = parseSheet(values);
            if (!parsed.ok) {
              return {
                status: 'error',
                message: 'Fix the highlighted fields and save again.',
                fieldErrors: parsed.errors,
              };
            }
            replaceLine(open.index, [parsed.text]);
            return { status: 'success', message: 'Line changed. Save the recipe to keep it.' };
          }}
          split={async (first, second) => {
            replaceLine(open.index, [first.trim(), second.trim()]);
            return {
              status: 'success',
              message: 'Split into two lines. Save the recipe to keep it.',
            };
          }}
          onSaved={setDone}
        />
      ) : null}
    </div>
  );
}
