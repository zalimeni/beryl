import type { ReactNode } from 'react';
import type { CookPose } from '../lib/brand/logo-file';
import { CookPicture } from './ui/logo';

/** The side of the cook picture in a page intro, in pixels. */
export const INTRO_PICTURE_SIZE = 72;

/**
 * The one-line intro at the top of Import, Recipes, and Plan: a small cook
 * picture to the left of a muted line of text. The picture is 72px, centred
 * on the text, with a 12px gap. The block has 16px below it (`.page-intro`
 * in `ui/ui.css`).
 *
 * One cook picture a view. A panel picture (empty, error, or success) wins
 * over this one. Where the page knows the state, pass `picture={false}`. Where
 * the state shows later, on the client or behind `Suspense`, a CSS rule in
 * `app-bar.css` hides the picture (it has the class `page-intro-cook`). The
 * text always stays. See "Logo and the cook" in docs/design.md.
 */
export function PageIntro({
  pose,
  picture = true,
  children,
}: {
  pose: CookPose;
  /** False hides the picture and keeps the text. */
  picture?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="page-intro">
      {picture ? (
        <CookPicture pose={pose} size={INTRO_PICTURE_SIZE} className="page-intro-cook" />
      ) : null}
      <p>{children}</p>
    </div>
  );
}
