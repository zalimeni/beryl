// Which logo file the app uses. Pure, so the choice is unit tested.
// `next.config.ts` calls it at build time with a check for files in `public/`.

/** The logo files, best first. SVG wins when both exist. */
export const LOGO_FILES = ['logo.svg', 'logo.png'] as const;

/**
 * The address of the logo image, or an empty string when there is none.
 * `exists` says whether a file is in `public/`.
 */
export function logoSrc(exists: (file: string) => boolean): string {
  const file = LOGO_FILES.find((candidate) => exists(candidate));
  return file === undefined ? '' : `/${file}`;
}
