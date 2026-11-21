// Which logo files the app uses. Pure, so the choice is unit tested.
// `next.config.ts` calls it at build time with a check for files in `public/`.
//
// There are two pictures. The mark is the small one, for the app bar and the
// install icons. The full badge is the large one, for the sign-in pages.

/** The full badge files, best first. SVG wins when both exist. */
export const LOGO_FILES = ['logo.svg', 'logo.png'] as const;

/** The small mark files, best first. SVG wins when both exist. */
export const MARK_FILES = ['logo-mark.svg', 'logo-mark.png'] as const;

/** The head-and-shoulders drawing, for the large pages. Best first. */
export const BUST_FILES = ['logo-bust.svg', 'logo-bust.png'] as const;

/** The Home Screen icon source: the badge on cream, with its own margin. Best first. */
export const ICON_FILES = ['logo-icon.svg', 'logo-icon.png'] as const;

/** Web addresses of the logo images. An empty string means "none, use the placeholder". */
export interface LogoSources {
  /** The full badge, for large uses (under about 64px is too small for it). */
  logo: string;
  /** The small mark, for the app bar and icons. */
  mark: string;
  /** The head-and-shoulders drawing, for the sign-in pages. It is the full badge when absent. */
  bust: string;
  /** The install icon source. Empty means build the icons from the mark. */
  icon: string;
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
 * - The bust is `logo-bust.*`, else the full badge, else the mark, else nothing.
 *
 * - The icon is `logo-icon.*`, else nothing. The install icons then use the mark.
 *
 * So one file is enough, and with neither file the app draws its placeholder.
 */
export function logoSources(exists: (file: string) => boolean): LogoSources {
  const logo = firstThatExists(LOGO_FILES, exists);
  const mark = firstThatExists(MARK_FILES, exists);
  const bust = firstThatExists(BUST_FILES, exists);
  const icon = firstThatExists(ICON_FILES, exists);
  return { logo: logo || mark, mark: mark || logo, bust: bust || logo || mark, icon };
}

/** The cook's poses. Each has a picture file, `cook-<pose>.svg` or `.png`. */
export const COOK_POSES = ['notepad', 'worried', 'thumbs-up', 'book', 'sheet', 'welcome'] as const;

export type CookPose = (typeof COOK_POSES)[number];

/** Web addresses of the pose pictures. A missing pose is not a key. */
export type CookSources = Partial<Record<CookPose, string>>;

/**
 * The pose pictures that exist. For each pose, `cook-<pose>.svg` wins over
 * `cook-<pose>.png`. A pose with no file is left out, and `cookSrc` then falls back.
 */
export function cookSources(exists: (file: string) => boolean): CookSources {
  const found: CookSources = {};
  for (const pose of COOK_POSES) {
    const src = firstThatExists([`cook-${pose}.svg`, `cook-${pose}.png`], exists);
    if (src) found[pose] = src;
  }
  return found;
}

/**
 * Reads the build-time setting (a JSON object of pose to address). Bad or
 * missing JSON means no poses: the bust is shown instead.
 */
export function parseCookSources(json: string | undefined): CookSources {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    if (typeof value !== 'object' || value === null) return {};
    const found: CookSources = {};
    for (const pose of COOK_POSES) {
      const src = (value as Record<string, unknown>)[pose];
      if (typeof src === 'string' && src) found[pose] = src;
    }
    return found;
  } catch {
    return {};
  }
}

/** The picture for a pose: its own file, else the bust address, else empty (draw nothing). */
export function cookSrc(pose: CookPose, sources: CookSources, bust: string): string {
  return sources[pose] ?? bust;
}
