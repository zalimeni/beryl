import { BarTitleFromPath } from '../../../components/bar-title-from-path';

// While a new page loads, the bar shows the new page's fixed title, read from
// the path, and nothing for a title that comes from data. Without this, the
// previous page's title would stay in the bar until the new page arrived.
export default function Loading() {
  return <BarTitleFromPath />;
}
