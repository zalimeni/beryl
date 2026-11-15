import { BarActionSlot } from '../../../components/bar-action-slot';

// The slot for the home page (`/`). A catch-all does not match the root, and a
// slot keeps its old content on a client navigation when the new path has no
// match, so the root needs its own page. Without it, the last page's action
// would stay in the bar on the home page.
export default function ActionSlotHome() {
  return <BarActionSlot path={[]} />;
}
