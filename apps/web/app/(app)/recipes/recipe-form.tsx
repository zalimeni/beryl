'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import {
  RATINGS,
  RECIPE_ROLES,
  RECIPE_STATUSES,
  ROLE_LABELS,
  STATUS_LABELS,
} from '../../../lib/recipes/options';
import { idleRecipeForm } from '../../../lib/recipes/state';
import type { FieldName, RecipeFormValues } from '../../../lib/recipes/validate';
import { saveRecipeAction } from './actions';

interface RecipeFormProps {
  /** Set when editing. Null creates a new recipe. */
  recipeId: string | null;
  initialValues: RecipeFormValues;
  /** Where Cancel goes. */
  cancelHref: string;
}

export function RecipeForm({ recipeId, initialValues, cancelHref }: RecipeFormProps) {
  const [state, action, pending] = useActionState(saveRecipeAction, idleRecipeForm);
  // After a failed save, show what the person typed, not the original values.
  const values = state.status === 'error' ? state.values : initialValues;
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
    <form action={action} className="recipe-form form" noValidate>
      {recipeId !== null ? <input type="hidden" name="id" value={recipeId} /> : null}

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
          Separate tags with commas, for example &ldquo;soup, weeknight&rdquo;. Up to 20 tags.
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
