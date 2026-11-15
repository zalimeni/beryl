import type { BarTitleText } from '../lib/nav/bar-title';

/**
 * The page title in the app bar, between the logo mark and the action.
 *
 * A fixed title is the page's one `h1`, so the page content does not draw it.
 * A title that comes from data shows only the section name, as plain text
 * that is not a heading, and the page keeps the full title as its `h1`.
 *
 * A long title is cut with an ellipsis on one line. It never wraps and never
 * pushes the action off the screen (see `.app-bar-title` in `app-bar.css`).
 */
export function BarTitle({ title }: { title: BarTitleText }) {
  return title.heading ? (
    <h1 className="app-bar-title">{title.text}</h1>
  ) : (
    <p className="app-bar-title">{title.text}</p>
  );
}
