'use client';

import Form from 'next/form';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import {
  REVIEW_FILTER_LABELS,
  REVIEW_FILTERS,
  SORT_CHOICES,
  SORT_LABELS,
  SOURCE_FILTER_LABELS,
  SOURCE_FILTERS,
  STATUS_FILTER_LABELS,
  STATUS_FILTERS,
  TIME_FILTER_LABELS,
  TIME_FILTERS,
  type ReviewFilter,
  type SortChoice,
  type SourceFilter,
  type StatusFilter,
  type TimeFilter,
} from '../lib/recipes/filters';
import { COURSE_LABELS, RECIPE_COURSES } from '../lib/recipes/options';
import {
  searchFormValues,
  submitsOnChange,
  syncFields,
  type SearchFormValues,
} from '../lib/recipes/search-form';
import type { RecipeCourse } from '../lib/recipes/types';
import { RecipeSearchBox } from './recipe-search-box';

interface RecipeSearchFormProps {
  /** What the address holds now, from the server. The fields show it. */
  q: string;
  status: StatusFilter;
  time: TimeFilter | null;
  source: SourceFilter | null;
  sort: SortChoice;
  reviewed: ReviewFilter | null;
  course: RecipeCourse | null;
  /** The tag the list is filtered by, or null. A new search keeps it. */
  tag: string | null;
  /** The list with the same filters but no tag. */
  clearTagHref: string;
  /** True in select mode. A new search stays in it. */
  select: boolean;
  /** True when a filter differs from the default, so "Clear filters" shows. */
  filtered: boolean;
}

/**
 * The recipe list's search and filters.
 *
 * It is a `next/form` GET form to `/recipes`. Without JavaScript it is an
 * ordinary form that loads the page with the query string. With JavaScript,
 * sending it is a client navigation: the app bar and tab bar stay, the page
 * is prefetched, and the results show a loading state while they arrive (see
 * the Suspense boundary on the page). The query parameter names are the same
 * either way. Choosing from a menu sends the form at once. Typing in the
 * search field updates the list after a short pause, with suggestions to
 * complete the words (`RecipeSearchBox`). Enter or the Search button still
 * send the form.
 */
export function RecipeSearchForm({
  q,
  status,
  time,
  source,
  sort,
  reviewed,
  course,
  tag,
  clearTagHref,
  select,
  filtered,
}: RecipeSearchFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const values: SearchFormValues = searchFormValues({
    q,
    status,
    time,
    source,
    sort,
    reviewed,
    course,
  });

  // The fields are not controlled, so a client navigation that changes the
  // address (the "Clear filters" link, or the back button) must be copied into
  // them. A field that already matches is left alone, so typing is not disturbed.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    syncFields((name) => {
      const control = form.elements.namedItem(name);
      // The search box owns its text, so it is not copied in here.
      if (name === 'q') return null;
      return control instanceof HTMLInputElement || control instanceof HTMLSelectElement
        ? control
        : null;
    }, values);
    // `values` is built from the seven props below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, status, time, source, sort, reviewed, course]);

  return (
    <Form
      ref={formRef}
      action="/recipes"
      className="form"
      role="search"
      onChange={(event) => {
        if (submitsOnChange(event.target as HTMLElement)) event.currentTarget.requestSubmit();
      }}
    >
      <div className="field">
        <label htmlFor="q">Search titles and ingredients</label>
        <RecipeSearchBox q={q} formRef={formRef} />
      </div>
      {select ? <input type="hidden" name="select" value="1" /> : null}
      {tag !== null ? (
        <div className="pill-row tag-filter">
          <input type="hidden" name="tag" value={tag} />
          <span>Tag</span>
          <span className="pill pill-plain">{tag}</span>
          <Link href={clearTagHref} className="link-block">
            Remove tag filter
          </Link>
        </div>
      ) : null}
      <div className="field-row">
        <div className="field">
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={values.status}>
            {STATUS_FILTERS.map((choice) => (
              <option key={choice} value={choice}>
                {STATUS_FILTER_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="time">Time</label>
          <select id="time" name="time" defaultValue={values.time}>
            <option value="">Any time</option>
            {TIME_FILTERS.map((choice) => (
              <option key={choice} value={choice}>
                {TIME_FILTER_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="source">Source</label>
          <select id="source" name="source" defaultValue={values.source}>
            <option value="">Any</option>
            {SOURCE_FILTERS.map((choice) => (
              <option key={choice} value={choice}>
                {SOURCE_FILTER_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="course">Course</label>
          <select id="course" name="course" defaultValue={values.course}>
            <option value="">Any</option>
            {RECIPE_COURSES.map((choice) => (
              <option key={choice} value={choice}>
                {COURSE_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="reviewed">Review</label>
          <select id="reviewed" name="reviewed" defaultValue={values.reviewed}>
            <option value="">Any</option>
            {REVIEW_FILTERS.map((choice) => (
              <option key={choice} value={choice}>
                {REVIEW_FILTER_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="sort">Sort</label>
          <select id="sort" name="sort" defaultValue={values.sort}>
            {SORT_CHOICES.map((choice) => (
              <option key={choice} value={choice}>
                {SORT_LABELS[choice]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary">
          Search
        </button>
        {filtered ? (
          <Link href="/recipes" className="link-block">
            Clear filters
          </Link>
        ) : null}
      </div>
    </Form>
  );
}
