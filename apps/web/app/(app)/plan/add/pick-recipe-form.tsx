'use client';

import { useActionState } from 'react';
import { CookPicture, LogoBust } from '../../../../components/ui/logo';
import { InfoHelp } from '../../../../components/ui/info-help';
import { idle } from '../../../../lib/forms';
import { KIND_HELP } from '../../../../lib/plan/help';
import { kindHref } from '../../../../lib/plan/links';
import { DAY_OFF, NOTE_MAX } from '../../../../lib/plan/notes';
import { PLAN_SLOTS, SLOT_LABELS, type PlanSlot } from '../../../../lib/plan/options';
import { logCookedAction, pickRecipeAction } from '../actions';

/** A recipe in the list, with the muted line under its title (course and total time). */
interface PickItem {
  id: string;
  title: string;
  detail?: string | null;
}

interface PickRecipeFormProps {
  day: string;
  /** The planned meal being swapped, or null to add a new one. */
  swapId: string | null;
  /** The meal that gets the chosen recipe as a side or dessert, or null. */
  mealId?: string | null;
  /** True to log the chosen recipe as cooked on the day, not plan it. */
  logging: boolean;
  /**
   * For a swap of a meal that later leftovers use (#448): the address of the
   * picker, so each recipe links to the step before the swap is saved.
   */
  swapStepHref?: string | null;
  /** The recipe the swapped meal has now. It is not offered again. */
  currentRecipeId: string | null;
  recipes: readonly PickItem[];
  hasMore: boolean;
  searched: boolean;
  /** Ranked options shown above the list. Empty when searching. */
  suggestions: readonly PickItem[];
  /** The heading over `suggestions`. Defaults to Suggestions. */
  suggestionsTitle?: string;
  /** The kind of meal being added. Each kind is a link, so the list can follow it. */
  slot?: PlanSlot;
  /** The search text, kept when the kind changes. */
  query?: string;
  /** True when the list holds only food that will exist, for Leftovers. */
  leftoversOnly?: boolean;
  /** True to offer a note with no recipe (Day off, free text) for this kind. */
  showNote?: boolean;
  /** Earlier notes, distinct, newest first, offered while typing a note. */
  noteSuggestions?: readonly string[];
  /**
   * For a meal that lists mains first (#450): `mains` when the list holds only
   * mains, with the other courses behind a link, and `all` when every course
   * was asked for. Null for any other list.
   */
  courseView?: 'mains' | 'all' | null;
}

/**
 * One form for the whole list: each recipe is a submit button that sends its
 * id. Adding also sends the kind of meal chosen above the list. It works
 * without JavaScript.
 */
export function PickRecipeForm({
  day,
  swapId,
  mealId = null,
  logging,
  swapStepHref = null,
  currentRecipeId,
  recipes,
  hasMore,
  searched,
  suggestions,
  suggestionsTitle,
  slot: chosenSlot = 'weeknight_meal',
  query = '',
  leftoversOnly = false,
  showNote = false,
  noteSuggestions = [],
  courseView = null,
}: PickRecipeFormProps) {
  const [state, action, pending] = useActionState(
    logging ? logCookedAction : pickRecipeAction,
    idle,
  );
  // The note controls sit inside the list form but belong to this form, by
  // their `form` attribute, so Enter in the text field adds the note and
  // never picks a recipe.
  const [noteState, noteAction, notePending] = useActionState(pickRecipeAction, idle);
  const noteFormId = 'plan-note-form';
  // A suggested recipe shows once, in Suggestions, and not again in the list.
  const suggested = new Set(suggestions.map((recipe) => recipe.id));
  const choices = recipes.filter(
    (recipe) => recipe.id !== currentRecipeId && !suggested.has(recipe.id),
  );
  const label = swapId ? 'Swap in' : logging ? 'Cooked' : 'Add';
  const pickButton = (recipe: PickItem) =>
    swapStepHref ? (
      <a href={`${swapStepHref}&to=${recipe.id}`} className="btn btn-primary">
        {label}
        <span className="visually-hidden"> {recipe.title}</span>
      </a>
    ) : (
      <button type="submit" name="recipe_id" value={recipe.id} className="btn btn-primary">
        {label}
        <span className="visually-hidden"> {recipe.title}</span>
      </button>
    );

  const showAllCoursesLink = (
    <a href={kindHref(day, chosenSlot, query, false, true)}>Show all courses</a>
  );
  const pickTitle = (recipe: PickItem) =>
    recipe.detail ? (
      <span className="plan-pick-text">
        <span>{recipe.title}</span>
        <span className="hint plan-pick-detail">{recipe.detail}</span>
      </span>
    ) : (
      <span>{recipe.title}</span>
    );

  const noteSection = (kind: PlanSlot) => (
    <section aria-labelledby="plan-note-heading" className="plan-note-section">
      <h2 id="plan-note-heading">
        {kind === 'weeknight_meal'
          ? 'Not cooking'
          : kind === 'leftovers'
            ? 'Not cooked at home'
            : 'Not a recipe'}
      </h2>
      {kind === 'weeknight_meal' ? (
        <div>
          <button
            type="submit"
            form={noteFormId}
            name="day_off"
            value="1"
            formNoValidate
            className="btn btn-secondary"
            disabled={notePending}
          >
            {DAY_OFF}
          </button>
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="plan-note">
          {kind === 'weeknight_meal'
            ? 'Or write what is planned'
            : kind === 'leftovers'
              ? 'Leftovers of something not cooked at home'
              : 'Or write what it is'}
        </label>
        <input
          id="plan-note"
          name="note"
          type="text"
          form={noteFormId}
          maxLength={NOTE_MAX}
          autoComplete="off"
          aria-describedby="plan-note-hint"
          list={noteSuggestions.length > 0 ? 'plan-note-options' : undefined}
        />
        {noteSuggestions.length > 0 ? (
          <datalist id="plan-note-options">
            {noteSuggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
        ) : null}
        <p id="plan-note-hint" className="hint">
          {kind === 'weeknight_meal'
            ? 'For example, Order in pizza. Up to 120 characters.'
            : kind === 'leftovers'
              ? 'For example, a restaurant meal. Up to 120 characters.'
              : 'For example, soup from the freezer. Up to 120 characters.'}
        </p>
      </div>
      <div>
        <button type="submit" form={noteFormId} className="btn btn-primary" disabled={notePending}>
          Add note
        </button>
      </div>
      {noteState.status === 'error' ? (
        <p role="alert" className="error">
          {noteState.message}
        </p>
      ) : null}
    </section>
  );

  return (
    <>
      {showNote ? (
        <form id={noteFormId} action={noteAction}>
          <input type="hidden" name="on" value={day} />
          <input type="hidden" name="slot" value={chosenSlot} />
        </form>
      ) : null}
      <form action={action} className="form">
        <input type="hidden" name="on" value={day} />
        {swapId ? <input type="hidden" name="swap" value={swapId} /> : null}
        {mealId ? <input type="hidden" name="meal" value={mealId} /> : null}
        <fieldset disabled={pending}>
          {swapId || mealId || logging ? null : (
            <fieldset>
              <legend>Kind of meal</legend>
              <input type="hidden" name="slot" value={chosenSlot} />
              <div className="plan-kinds">
                {PLAN_SLOTS.map((slot) => {
                  const help = KIND_HELP[slot];
                  return (
                    <div key={slot} className="plan-kind">
                      <a
                        className="plan-kind-link"
                        href={kindHref(day, slot, query)}
                        aria-current={slot === chosenSlot ? 'true' : undefined}
                      >
                        {SLOT_LABELS[slot]}
                      </a>
                      {help ? (
                        <>
                          <p className="hint plan-kind-hint">{help.hint}</p>
                          <InfoHelp label={help.buttonLabel}>
                            {help.sheet.map((line) => (
                              <p key={line}>{line}</p>
                            ))}
                          </InfoHelp>
                        </>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}

          {showNote && chosenSlot !== 'leftovers' ? noteSection(chosenSlot) : null}

          {state.status === 'error' ? (
            <p role="alert" className="error">
              {state.message}
            </p>
          ) : null}

          {suggestions.length > 0 ? (
            <section aria-labelledby="plan-suggestions">
              <h2 id="plan-suggestions">{suggestionsTitle ?? 'Suggestions'}</h2>
              <p className="hint">
                {suggestionsTitle
                  ? 'Frozen in the last 3 months, so they come first.'
                  : 'Not made for a while, so they come first.'}
              </p>
              <div className="card card-flush">
                <ul className="plan-picks">
                  {suggestions.map((recipe) => (
                    <li key={recipe.id} className="plan-pick">
                      {pickTitle(recipe)}
                      {pickButton(recipe)}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ) : null}

          {choices.length === 0 && suggestions.length === 0 && leftoversOnly ? (
            <div className="empty">
              <p>
                {searched
                  ? 'No planned or cooked recipes match that search.'
                  : 'Nothing planned earlier this week or cooked in the last seven days.'}
              </p>
              <p>
                <a href={kindHref(day, chosenSlot, query, true)}>Show all recipes</a>
              </p>
            </div>
          ) : null}
          {choices.length === 0 && suggestions.length === 0 && courseView === 'mains' ? (
            <div className="empty">
              <p>No mains in the book yet.</p>
              <p>{showAllCoursesLink}</p>
            </div>
          ) : null}
          {choices.length === 0 &&
          suggestions.length === 0 &&
          !leftoversOnly &&
          courseView !== 'mains' ? (
            <div className="empty">
              {searched ? <LogoBust size={120} /> : <CookPicture pose="book" size={120} />}
              <p>{searched ? 'No recipes match that search.' : 'No recipes in the book yet.'}</p>
            </div>
          ) : null}
          {choices.length > 0 ? (
            <section aria-labelledby="plan-all-recipes">
              <h2 id="plan-all-recipes">
                {searched
                  ? 'Search results'
                  : leftoversOnly
                    ? 'Planned or cooked lately'
                    : 'All recipes'}
              </h2>
              {courseView === 'mains' ? (
                <p className="hint">Showing mains. {showAllCoursesLink}</p>
              ) : null}
              {courseView === 'all' ? (
                <p className="hint">
                  <a href={kindHref(day, chosenSlot, query)}>Show mains only</a>
                </p>
              ) : null}
              {leftoversOnly ? (
                <p className="hint">
                  Only food that will exist.{' '}
                  <a href={kindHref(day, chosenSlot, query, true)}>Show all recipes</a>
                </p>
              ) : null}
              <div className="card card-flush">
                <ul className="plan-picks">
                  {choices.map((recipe) => (
                    <li key={recipe.id} className="plan-pick">
                      {pickTitle(recipe)}
                      {pickButton(recipe)}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ) : null}
          {hasMore ? (
            <p className="hint">Showing the newest recipes. Search to find others.</p>
          ) : null}
          {showNote && chosenSlot === 'leftovers' ? noteSection('leftovers') : null}
        </fieldset>
      </form>
    </>
  );
}
