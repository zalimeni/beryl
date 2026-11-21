import { notFound } from 'next/navigation';

// The slot catch-alls in @title and @action also match paths that belong to
// routes outside this group, such as /sign-in. Without a fallback for
// `children`, Next.js (strict route matching) finds no complete route for
// those pages and answers 404 in dev. This fallback is never the page for a
// real URL: it keeps the route tree complete and 404s anything else.
export default function Default() {
  notFound();
}
