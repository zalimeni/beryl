'use client';

import Link from 'next/link';
import { useActionState, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Notice } from '../../../components/ui/notice';
import {
  clearDraft,
  decideOnOpen,
  DRAFT_DEBOUNCE_MS,
  draftBaseline,
  holdsDraftWrites,
  readStoredDraft,
  seedDraft,
  writeDraft,
  type DraftStorage,
} from '../../../lib/recipes/draft';
import {
  COURSE_LABELS,
  RATINGS,
  RECIPE_COURSES,
  RECIPE_ROLES,
  RECIPE_STATUSES,
  ROLE_LABELS,
  STATUS_LABELS,
} from '../../../lib/recipes/options';
import { idleRecipeForm } from '../../../lib/recipes/state';
import {
  emptyValues,
  readFormValues,
  type FieldName,
  type RecipeFormValues,
} from '../../../lib/recipes/validate';
import { INCOMPLETE_FIELD, INCOMPLETE_PREVIEW } from '../../../lib/recipes/import/partial';
import { IMAGE_SOURCE_FIELD } from '../../../lib/recipes/images/paths';
import { IMPORT_RUN_FIELD } from '../../../lib/import-log/ids';
import { saveRecipeAction } from './actions';
import { BuyAsLines } from './buy-as-lines';
import { LineFixes } from './line-fixes';

interface RecipeFormProps {
  /** Set when editing. Null creates a new recipe. */
  recipeId: string | null;
  initialValues: RecipeFormValues;
  /** Where Cancel goes. */
  cancelHref: string;
  /** The recipe was read from a preview-only page. A new recipe is then saved flagged. */
  incomplete?: boolean;
  /** The picture address the import found. A new recipe fetches and stores it on save. */
  imageUrl?: string | null;
  /** The import's id in the log. Set only by the link import, for a new recipe. */
  importRunId?: string | null;
}

/** The browser's localStorage, or null where it is missing or blocked. */
function deviceStorage(): DraftStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function RecipeForm({
  recipeId,
  initialValues,
  cancelHref,
  incomplete = false,
  imageUrl = null,
  importRunId = null,
}: RecipeFormProps) {
  const [state, action, pending] = useActionState(saveRecipeAction, idleRecipeForm);
  const formRef = useRef<HTMLFormElement>(null);
  const draft = useRecipeDraft(formRef, recipeId, initialValues);
  // After a failed save, show what the person typed, not the original values.
  const values = state.status === 'error' ? state.values : draft.startValues;
  const errors = state.status === 'error' ? state.fieldErrors : {};

  const fieldProps = (name: FieldName, hint?: boolean) => {
    const describedBy = [hint ? `${name}-hint` : null, errors[name] ? `${name}-error` : null]
      .filter(Boolean)
      .join(' ');
    return {
      id: name,
      name,
      'aria-invalid': errors[name] ? true : undefined,
      'aria-describedby': describedBy === '' ? undefined : describedBy,
    } as const;
  };

  const fieldError = (name: FieldName) =>
    errors[name] ? (
      <p id={`${name}-error`} className="error field-error">
        {errors[name]}
      </p>
    ) : null;

  return (
    <form
      key={draft.formKey}
      ref={formRef}
      action={action}
      onInput={draft.onInput}
      onSubmit={draft.onSubmit}
      className="recipe-form form"
      noValidate
    >
      {recipeId !== null ? <input type="hidden" name="id" value={recipeId} /> : null}
      {imageUrl !== null && recipeId === null ? (
        <input type="hidden" name={IMAGE_SOURCE_FIELD} value={imageUrl} />
      ) : null}
      {importRunId !== null && recipeId === null ? (
        <input type="hidden" name={IMPORT_RUN_FIELD} value={importRunId} />
      ) : null}
      {incomplete && recipeId === null ? (
        <input type="hidden" name={INCOMPLETE_FIELD} value={INCOMPLETE_PREVIEW} />
      ) : null}

      {draft.offered !== null ? (
        <Notice role="status">
          <p>You have unsaved changes from earlier.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={draft.restore}>
              Restore
            </button>
            <button type="button" className="btn btn-secondary" onClick={draft.discard}>
              Discard
            </button>
          </div>
        </Notice>
      ) : null}

      {draft.earlier !== null ? (
        <Notice role="status">
          <p>
            There is an earlier draft with your changes on this device. The import would replace it.
          </p>
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={draft.replaceWithImport}>
              Use the new import
            </button>
            <button type="button" className="btn btn-secondary" onClick={draft.keepEarlier}>
              Keep my earlier draft
            </button>
          </div>
        </Notice>
      ) : null}

      {draft.unavailable ? (
        <p className="hint">This device is not keeping a draft. Save before you leave the page.</p>
      ) : null}

      {state.status === 'error' ? (
        <p role="alert" className="error">
          {state.message}
        </p>
      ) : null}

      <div className="field">
        <label htmlFor="title">Title</label>
        <input
          {...fieldProps('title')}
          type="text"
          defaultValue={values.title}
          required
          maxLength={200}
          autoComplete="off"
        />
        {fieldError('title')}
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="activeMinutes">Active minutes</label>
          <input
            {...fieldProps('activeMinutes', true)}
            type="text"
            inputMode="numeric"
            defaultValue={values.activeMinutes}
            autoComplete="off"
          />
          <p id="activeMinutes-hint" className="hint">
            Hands-on time.
          </p>
          {fieldError('activeMinutes')}
        </div>
        <div className="field">
          <label htmlFor="unattendedMinutes">Unattended minutes</label>
          <input
            {...fieldProps('unattendedMinutes', true)}
            type="text"
            inputMode="numeric"
            defaultValue={values.unattendedMinutes}
            autoComplete="off"
          />
          <p id="unattendedMinutes-hint" className="hint">
            Baking, simmering, resting.
          </p>
          {fieldError('unattendedMinutes')}
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="role">Role</label>
          <select {...fieldProps('role')} defaultValue={values.role}>
            {RECIPE_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          {fieldError('role')}
        </div>
        <div className="field">
          <label htmlFor="status">Status</label>
          <select {...fieldProps('status')} defaultValue={values.status}>
            {RECIPE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
          {fieldError('status')}
        </div>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="servings">Servings</label>
          <input
            {...fieldProps('servings')}
            type="text"
            inputMode="numeric"
            defaultValue={values.servings}
            autoComplete="off"
          />
          {fieldError('servings')}
        </div>
        <div className="field">
          <label htmlFor="rating">Rating</label>
          <select {...fieldProps('rating')} defaultValue={values.rating}>
            <option value="">Not rated</option>
            {RATINGS.map((rating) => (
              <option key={rating} value={rating}>
                {rating} out of 5
              </option>
            ))}
          </select>
          {fieldError('rating')}
        </div>
      </div>

      <div className="field">
        <label htmlFor="ingredients">Ingredients</label>
        <textarea
          {...fieldProps('ingredients', true)}
          rows={10}
          defaultValue={values.ingredients}
          autoCapitalize="none"
          spellCheck={false}
        />
        <p id="ingredients-hint" className="hint">
          One ingredient per line, for example &ldquo;2 tbsp olive oil&rdquo;. A line that ends with
          a colon, such as &ldquo;For the sauce:&rdquo;, starts a section. Lines we are unsure about
          are marked for a quick check later. They still save.
        </p>
        {fieldError('ingredients')}
      </div>

      <BuyAsLines
        textareaId="ingredients"
        initialText={values.ingredients}
        initialValue={values.buyAs}
        error={errors.buyAs}
      />

      <LineFixes textareaId="ingredients" initialText={values.ingredients} />

      <div className="field">
        <label htmlFor="steps">Steps</label>
        <textarea {...fieldProps('steps', true)} rows={8} defaultValue={values.steps} />
        <p id="steps-hint" className="hint">
          One step per line. Do not number them. The page does that.
        </p>
        {fieldError('steps')}
      </div>

      <div className="field">
        <label htmlFor="notes">Notes</label>
        <textarea {...fieldProps('notes')} rows={4} defaultValue={values.notes} />
        {fieldError('notes')}
      </div>

      <fieldset
        className="field course-picker"
        aria-describedby={['courses-hint', errors.courses ? 'courses-error' : null]
          .filter(Boolean)
          .join(' ')}
      >
        <legend>Course</legend>
        <ul className="pill-row course-chips" role="list">
          {RECIPE_COURSES.map((course) => (
            <li key={course}>
              <label className="course-chip">
                <input
                  type="checkbox"
                  name="courses"
                  value={course}
                  defaultChecked={values.courses.split(',').includes(course)}
                />
                <span className="pill pill-plain">{COURSE_LABELS[course]}</span>
              </label>
            </li>
          ))}
        </ul>
        <p id="courses-hint" className="hint">
          Choose all that fit. A soup can be a main and a side. Component is for sauces, stocks,
          dressings, and the like.
        </p>
        {fieldError('courses')}
      </fieldset>

      <div className="field">
        <label htmlFor="tags">Tags</label>
        <input
          {...fieldProps('tags', true)}
          type="text"
          defaultValue={values.tags}
          autoComplete="off"
          autoCapitalize="none"
        />
        <p id="tags-hint" className="hint">
          Separate tags with commas, for example &ldquo;soup, weeknight&rdquo;. Up to 20 tags. A tag
          such as &ldquo;dinner&rdquo; or &ldquo;dessert&rdquo; is saved as a course instead.
        </p>
        {fieldError('tags')}
      </div>

      <div className="field">
        <label htmlFor="sourceName">Source name</label>
        <input
          {...fieldProps('sourceName')}
          type="text"
          defaultValue={values.sourceName}
          autoComplete="off"
        />
        {fieldError('sourceName')}
      </div>

      <div className="field">
        <label htmlFor="sourceUrl">Source web address</label>
        <input
          {...fieldProps('sourceUrl')}
          type="url"
          inputMode="url"
          defaultValue={values.sourceUrl}
          autoComplete="off"
          autoCapitalize="none"
        />
        {fieldError('sourceUrl')}
      </div>

      <div className="field">
        <label className="check" htmlFor="excludeFromFixtures">
          <input
            {...fieldProps('excludeFromFixtures', true)}
            type="checkbox"
            defaultChecked={values.excludeFromFixtures === 'on'}
          />
          <span>Keep this recipe&rsquo;s lines out of shared test data</span>
        </label>
        <p id="excludeFromFixtures-hint" className="hint">
          When we fix how a line is read, the fix may be shared as a test for the reader. Tick this
          to keep this recipe&rsquo;s lines out.
        </p>
        {fieldError('excludeFromFixtures')}
      </div>

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : 'Save recipe'}
        </button>
        <Link href={cancelHref} className="btn btn-secondary">
          Cancel
        </Link>
      </div>
    </form>
  );
}

/**
 * Keep a draft of the form on this device (see `lib/recipes/draft.ts`). The
 * recipe page clears it after a successful save, from the `saved` flag that
 * `saveRecipeAction` adds to the address.
 */
function useRecipeDraft(
  formRef: RefObject<HTMLFormElement | null>,
  recipeId: string | null,
  initialValues: RecipeFormValues,
) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [startValues, setStartValues] = useState(initialValues);
  const [formKey, setFormKey] = useState(0);
  const [offered, setOffered] = useState<RecipeFormValues | null>(null);
  // An edited draft that an import would replace, held until the person chooses.
  const [earlier, setEarlier] = useState<RecipeFormValues | null>(null);
  // Set while the Restore / Discard notice or the import question is open
  // (see `holdsDraftWrites`). The older draft stays on the device as it was,
  // so nothing typed in the meantime may overwrite it.
  const earlierPending = useRef(false);
  const [unavailable, setUnavailable] = useState(false);

  // Read once on mount. Storage only exists in the browser.
  useEffect(() => {
    const storage = deviceStorage();
    const decision = decideOnOpen(
      recipeId,
      initialValues,
      emptyValues,
      storage === null ? { ok: false } : readStoredDraft(storage, recipeId),
    );
    // A one-time read from the device after hydration. The server cannot see
    // it, so it cannot be part of the first render.
    earlierPending.current = holdsDraftWrites(decision);
    /* eslint-disable react-hooks/set-state-in-effect */
    switch (decision.action) {
      case 'unavailable':
        setUnavailable(true);
        break;
      case 'offer':
        setOffered(decision.draft);
        break;
      case 'ask':
        setEarlier(decision.draft);
        break;
      case 'replace':
        // A newer import wins over an older, unedited draft. It is kept at
        // once, so a closed tab straight after the import does not lose it.
        if (storage === null || !seedDraft(storage, recipeId, initialValues, emptyValues)) {
          setUnavailable(true);
        }
        break;
      case 'none':
        break;
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    // initialValues is the form's starting point; a new one remounts the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeId]);

  // A new recipe is compared with the empty form, so imported values stay a draft.
  const baseline = draftBaseline(recipeId, initialValues, emptyValues);

  const saveNow = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const form = formRef.current;
    const storage = deviceStorage();
    if (form === null || earlierPending.current) return;
    const ok =
      storage !== null &&
      writeDraft(storage, recipeId, readFormValues(new FormData(form)), baseline);
    setUnavailable(!ok);
  }, [formRef, recipeId, baseline]);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const onInput = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(saveNow, DRAFT_DEBOUNCE_MS);
  }, [saveNow]);

  // Write at once before saving, so a save that fails part way loses nothing.
  // Saving answers the Restore / Discard notice, so the hold ends first.
  const onSubmit = useCallback(() => {
    if (offered !== null) earlierPending.current = false;
    saveNow();
    setOffered(null);
  }, [saveNow, offered]);

  const restore = useCallback(() => {
    if (offered === null) return;
    // The draft stays as it was. The next change writes over it.
    earlierPending.current = false;
    setStartValues(offered);
    setFormKey((key) => key + 1);
    setOffered(null);
  }, [offered]);

  // Use the import: it replaces the earlier draft, and the form shows it.
  const replaceWithImport = useCallback(() => {
    earlierPending.current = false;
    setEarlier(null);
    const storage = deviceStorage();
    setUnavailable(storage === null || !seedDraft(storage, recipeId, initialValues, emptyValues));
    setStartValues(initialValues);
    setFormKey((key) => key + 1);
    // initialValues is the form's starting point; a new one remounts the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeId]);

  // Keep the earlier draft: it stays on the device as it was, and the form shows it.
  const keepEarlier = useCallback(() => {
    if (earlier === null) return;
    earlierPending.current = false;
    setStartValues(earlier);
    setFormKey((key) => key + 1);
    setEarlier(null);
  }, [earlier]);

  const discard = useCallback(() => {
    earlierPending.current = false;
    setOffered(null);
    const storage = deviceStorage();
    // Anything typed since the page opened is kept; the old draft is dropped.
    const form = formRef.current;
    const ok =
      storage !== null &&
      (form === null
        ? clearDraft(storage, recipeId)
        : writeDraft(storage, recipeId, readFormValues(new FormData(form)), baseline));
    setUnavailable(!ok);
  }, [formRef, recipeId, baseline]);

  return {
    formRef,
    formKey,
    startValues,
    offered,
    earlier,
    unavailable,
    onInput,
    onSubmit,
    restore,
    discard,
    replaceWithImport,
    keepEarlier,
  };
}
