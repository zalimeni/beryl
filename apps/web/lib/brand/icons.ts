// The install icons. Pure: sizes and file names, shared by the manifest and
// the icon route, so the two cannot disagree.

export interface PwaIcon {
  /** The file name in the URL, under /pwa-icons/. */
  file: string;
  /** Width and height in pixels. The icons are square. */
  size: number;
  /**
   * A maskable icon fills the whole square and keeps the letter inside the
   * centre, because a phone may crop it to a circle or a rounded square.
   */
  maskable: boolean;
}

export const PWA_ICONS: readonly PwaIcon[] = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
];

/** The icon for a file name, or undefined. */
export function findPwaIcon(file: string): PwaIcon | undefined {
  return PWA_ICONS.find((icon) => icon.file === file);
}

/** The letter's share of the icon's width. The maskable one keeps to the safe zone. */
export function glyphScale(maskable: boolean): number {
  return maskable ? 0.58 : 0.78;
}

// A heavy "B" drawn as shapes on a 100 by 100 grid, so the icon needs no font
// file. The outer outline and the two holes are one path, filled even-odd.
export const GLYPH_PATH =
  'M22 12H54C72 12 80 22 80 34C80 43 75 49 68 52C78 55 84 62 84 72C84 86 74 94 56 94H22Z' +
  'M40 27V46H52C58 46 61 43 61 36.5C61 30 58 27 52 27Z' +
  'M40 60V79H54C61 79 65 76 65 69.5C65 63 61 60 54 60Z';

/** Moves the glyph's middle (53, 53) to the middle of the grid, then scales it. */
export function glyphTransform(scale: number): string {
  return `translate(50 50) scale(${scale}) translate(-53 -53)`;
}
