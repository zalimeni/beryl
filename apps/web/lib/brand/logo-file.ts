// Which logo files the app uses. Pure, so the choice is unit tested.
// `next.config.ts` calls it at build time with a check for files in `public/`.
//
// There are two pictures. The mark is the small one, for the app bar and the
// install icons. The full badge is the large one, for the sign-in pages.

/** The full badge files, best first. SVG wins when both exist. */
export const LOGO_FILES = ['logo.svg', 'logo.png'] as const;

/** The small mark files, best first. SVG wins when both exist. */
export const MARK_FILES = ['logo-mark.svg', 'logo-mark.png'] as const;

/** Web addresses of the logo images. An empty string means "none, use the placeholder". */
export interface LogoSources {
  /** The full badge, for large uses (under about 64px is too small for it). */
  logo: string;
  /** The small mark, for the app bar and icons. */
  mark: string;
}

function firstThatExists(files: readonly string[], exists: (file: string) => boolean): string {
  const file = files.find((candidate) => exists(candidate));
  return file === undefined ? '' : `/${file}`;
}

/**
 * The logo images to use. `exists` says whether a file is in `public/`.
 *
 * - The mark is `logo-mark.*`, else the full badge, else nothing.
 * - The full badge is `logo.*`, else the mark, else nothing.
 *
 * So one file is enough, and with neither file the app draws its placeholder.
 */
export function logoSources(exists: (file: string) => boolean): LogoSources {
  const logo = firstThatExists(LOGO_FILES, exists);
  const mark = firstThatExists(MARK_FILES, exists);
  return { logo: logo || mark, mark: mark || logo };
}
