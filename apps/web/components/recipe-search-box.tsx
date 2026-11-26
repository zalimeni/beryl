'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import {
  completeWord,
  rankSuggestions,
  withoutCurrentWord,
  type VocabularyEntry,
} from '@beryl/core';
import { COURSE_LABELS, isRecipeCourse } from '../lib/recipes/options';
import {
  LIVE_SEARCH_DELAY_MS,
  liveSearchHref,
  liveSearchText,
  moveActive,
} from '../lib/recipes/search-form';

interface RecipeSearchBoxProps {
  /** What the address holds now, from the server. */
  q: string;
  /** The form the box sits in, to read its other fields when it searches. */
  formRef: React.RefObject<HTMLFormElement | null>;
}

const SUGGESTIONS_URL = '/recipes/suggestions';

function optionLabel(entry: VocabularyEntry): string {
  if (entry.kind === 'tag') return `${entry.text} (tag)`;
  if (entry.kind === 'course') {
    return `${isRecipeCourse(entry.text) ? COURSE_LABELS[entry.text] : entry.text} (course)`;
  }
  return entry.text;
}

/**
 * The search field of the recipe list: a combobox (ARIA 1.2, list
 * autocomplete). The list updates as the person types, after a short pause,
 * by replacing the address, so back and sharing keep working. Suggestions
 * come from a word list fetched once and ranked here. Down and up keys move
 * through them, Enter picks one, Escape closes them. Choosing a word
 * completes the text. Choosing a tag or a course sets that filter and takes
 * the word out of the text. With no suggestion marked, Enter sends the form
 * as before, and without scripting the field is a plain search field.
 */
export function RecipeSearchBox({ q, formRef }: RecipeSearchBoxProps) {
  const router = useRouter();
  const listId = useId();
  const [value, setValue] = useState(q);
  const [vocabulary, setVocabulary] = useState<VocabularyEntry[] | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetching = useRef(false);
  // Texts this box has sent. The page echoing one back is not a new address.
  const sent = useRef(new Set<string>());

  // An address change that this box did not make (Clear filters, back) is
  // copied into the field. An echo of what was typed is left alone, so typing
  // ahead of the page is not undone.
  useEffect(() => {
    if (sent.current.has(q)) return;
    sent.current.clear();
    setValue(q);
    setOpen(false);
  }, [q]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const options = open && vocabulary !== null ? rankSuggestions(vocabulary, value) : [];
  const expanded = options.length > 0;
  const optionId = (index: number) => `${listId}-option-${index}`;

  function search(text: string, overrides: Record<string, string> = {}) {
    const form = formRef.current;
    if (!form) return;
    const fields = [...new FormData(form).entries()].filter(
      (pair): pair is [string, string] => typeof pair[1] === 'string',
    );
    const sentText = liveSearchText(text);
    sent.current.add(sentText);
    startTransition(() => {
      router.replace(liveSearchHref(fields, { q: sentText, ...overrides }), { scroll: false });
    });
  }

  function cancelPending() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }

  function loadVocabulary() {
    if (vocabulary !== null || fetching.current) return;
    fetching.current = true;
    fetch(SUGGESTIONS_URL, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error(`suggestions ${response.status}`);
        return response.json() as Promise<VocabularyEntry[]>;
      })
      .then(setVocabulary)
      .catch((error: unknown) => {
        // Suggestions are an extra. Search works without them, and the next
        // focus tries again.
        console.error('recipe suggestions', error);
      })
      .finally(() => {
        fetching.current = false;
      });
  }

  function choose(entry: VocabularyEntry) {
    cancelPending();
    setOpen(false);
    setActive(-1);
    if (entry.kind === 'word') {
      const text = completeWord(value, entry.text);
      setValue(text);
      search(text);
      return;
    }
    const text = withoutCurrentWord(value);
    setValue(text);
    search(text, { [entry.kind]: entry.text });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!expanded) {
        if (vocabulary !== null) setOpen(true);
        return;
      }
      event.preventDefault();
      setActive(moveActive(active, options.length, event.key));
    } else if (event.key === 'Enter') {
      const entry = options[active];
      if (expanded && entry) {
        event.preventDefault();
        choose(entry);
      } else {
        // The form sends itself, so the pending live search is not needed.
        cancelPending();
        setOpen(false);
      }
    } else if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="combobox">
      <input
        id="q"
        name="q"
        type="search"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        value={value}
        onFocus={loadVocabulary}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          const text = event.target.value;
          setValue(text);
          setOpen(true);
          setActive(-1);
          loadVocabulary();
          cancelPending();
          timer.current = setTimeout(() => search(text), LIVE_SEARCH_DELAY_MS);
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Suggestions"
        className="combobox-list"
        hidden={!expanded}
      >
        {options.map((entry, index) => (
          <li
            key={`${entry.kind}:${entry.text}`}
            id={optionId(index)}
            role="option"
            aria-selected={index === active}
            className="combobox-option"
            // Keep focus in the field, so the click is not lost to a blur.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(entry)}
          >
            {optionLabel(entry)}
          </li>
        ))}
      </ul>
      <p role="status" className="visually-hidden">
        {expanded ? `${options.length} suggestions` : ''}
      </p>
    </div>
  );
}
