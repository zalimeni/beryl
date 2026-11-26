// Where an imported recipe came from, in plain words. Pure. Labels stay plain:
// see docs/voice.md ("Where she does not").

export type SourceKind = 'link' | 'paprika' | 'instagram' | 'shared';

export const SOURCE_KIND_LABELS: Readonly<Record<SourceKind, string>> = {
  link: 'Link',
  paprika: 'Paprika file',
  instagram: 'Instagram post',
  shared: 'Shared link',
};

/** The hidden form field that carries a link import's source data to the editor's save. */
export const SOURCE_DATA_FIELD = 'source_data';

/** True for a kind the database accepts. */
export function isSourceKind(value: unknown): value is SourceKind {
  return typeof value === 'string' && Object.hasOwn(SOURCE_KIND_LABELS, value);
}

/** What an importer hands over to be kept as a recipe's source data. */
export interface SourceInput {
  kind: SourceKind;
  /** The address the source came from. Kept only when it is an http or https address. */
  url: string | null;
  /** Plain text or minimal Markdown. */
  content: string;
}

/** The source of one recipe, as the Source data sheet shows it. */
export interface RecipeSource {
  kind: SourceKind;
  /** The address the source came from, or null. Only an http or https address. */
  url: string | null;
  /** When the source was last stored, as an ISO timestamp. */
  capturedAt: string;
  /** Plain text or minimal Markdown. Untrusted: show it as text only. */
  content: string;
}
