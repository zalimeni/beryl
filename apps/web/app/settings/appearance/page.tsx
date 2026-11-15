import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '../../../components/site-header';
import { Page } from '../../../components/ui/page';
import { DENSITIES, DENSITY_LABELS, THEMES, THEME_LABELS } from '../../../lib/appearance/settings';
import { getAppearance } from '../../../lib/appearance/server';
import { requireSignedIn } from '../../../lib/auth/session';
import { saveAppearance } from './actions';

export const metadata: Metadata = { title: 'Appearance · Beryl' };

const DENSITY_HINTS = {
  roomy: 'Recipes show as cards with a picture tile.',
  compact: 'Recipes show as one row each, so more fit on screen.',
} as const;

export default async function AppearancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Any signed-in person may set how this device looks. It touches no data.
  const viewer = await requireSignedIn();
  const { saved } = await searchParams;
  const { theme, density } = await getAppearance();

  return (
    <>
      <SiteHeader role={viewer.kind === 'member' ? viewer.role : undefined} />
      <Page title="Appearance">
        <p>
          <Link href="/settings" className="link-block">
            Settings
          </Link>
        </p>
        <p>These choices apply to this device only. Other devices keep their own.</p>

        <form action={saveAppearance} className="form">
          <fieldset>
            <legend>Theme</legend>
            <div className="choices">
              {THEMES.map((choice) => (
                <label key={choice} className="check">
                  <input
                    type="radio"
                    name="theme"
                    value={choice}
                    defaultChecked={choice === theme}
                  />
                  {THEME_LABELS[choice]}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>List density</legend>
            <div className="choices">
              {DENSITIES.map((choice) => (
                <label key={choice} className="check">
                  <input
                    type="radio"
                    name="density"
                    value={choice}
                    defaultChecked={choice === density}
                    aria-describedby={`density-${choice}-hint`}
                  />
                  {DENSITY_LABELS[choice]}
                </label>
              ))}
            </div>
            <ul className="hint-list">
              {DENSITIES.map((choice) => (
                <li key={choice} id={`density-${choice}-hint`} className="hint">
                  {DENSITY_LABELS[choice]}: {DENSITY_HINTS[choice]}
                </li>
              ))}
            </ul>
          </fieldset>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary">
              Save
            </button>
            {saved === '1' ? (
              <p role="status" className="success">
                Saved on this device.
              </p>
            ) : null}
          </div>
        </form>
      </Page>
    </>
  );
}
