import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../../components/site-header';
import { Page } from '../../../components/ui/page';
import { requireRole } from '../../../lib/auth/session';
import { createPreferencesClient } from '../../../lib/preferences/client';
import '../settings.css';
import {
  INGREDIENT_LIST_ID,
  NoteForm,
  NoteRow,
  PreferenceForm,
  PreferenceRow,
} from './preferences-forms';

export const metadata: Metadata = { title: 'Preferences · Beryl' };

export default async function PreferencesPage() {
  // Convenience check. RLS returns no rows to any other role.
  const member = await requireRole(['admin', 'editor']);

  const supabase = await createPreferencesClient();
  const [preferences, ingredients, notes] = await Promise.all([
    supabase
      .from('preferences')
      .select('*')
      .order('active', { ascending: false })
      .order('created_at'),
    supabase.from('canonical_ingredients').select('id, name').order('name'),
    // The view lists only notes that have not expired. It runs with the
    // caller's rights, so RLS applies.
    supabase.from('active_preference_notes').select('*').order('expires_on').order('created_at'),
  ]);
  if (preferences.error) {
    throw new Error('load preferences', { cause: preferences.error });
  }
  if (ingredients.error) {
    throw new Error('load ingredients', { cause: ingredients.error });
  }
  if (notes.error) {
    throw new Error('load notes', { cause: notes.error });
  }

  const ingredientNames = new Map(ingredients.data.map((row) => [row.id, row.name]));

  return (
    <>
      <SiteHeader role={member.role} />
      <Page title="Preferences">
        <p>
          <Link href="/settings" className="link-block">
            Settings
          </Link>
        </p>

        <datalist id={INGREDIENT_LIST_ID}>
          {ingredients.data.map((row) => (
            <option key={row.id} value={row.name} />
          ))}
        </datalist>

        <section aria-labelledby="standing-heading">
          <h2 id="standing-heading">Standing preferences</h2>
          <p>
            Preferences guide which recipes are suggested. They never remove items from the grocery
            list.
          </p>
          {preferences.data.length === 0 ? (
            <p>No preferences yet.</p>
          ) : (
            <ul className="settings-list">
              {preferences.data.map((row) => (
                <PreferenceRow
                  key={row.id}
                  preference={{
                    id: row.id,
                    ruleText: row.rule_text,
                    ingredientName: row.canonical_ingredient_id
                      ? (ingredientNames.get(row.canonical_ingredient_id) ?? '')
                      : '',
                    ruleType: row.rule_type,
                    active: row.active,
                  }}
                />
              ))}
            </ul>
          )}
          <h3>Add a preference</h3>
          <PreferenceForm />
        </section>

        <section aria-labelledby="notes-heading">
          <h2 id="notes-heading">Temporary notes</h2>
          <p>
            A note applies until the end of this week or next week, then drops off by itself. A week
            ends the day before your planning day, or on Sunday if none is set. Dates follow the
            time zone in your household settings, or UTC if none is set.
          </p>
          {notes.data.length === 0 ? (
            <p>No active notes.</p>
          ) : (
            <ul className="settings-list">
              {notes.data.map((row) => (
                <NoteRow
                  key={row.id}
                  note={{ id: row.id, noteText: row.note_text, expiresOn: row.expires_on }}
                />
              ))}
            </ul>
          )}
          <h3>Add a note</h3>
          <NoteForm />
        </section>
      </Page>
    </>
  );
}
