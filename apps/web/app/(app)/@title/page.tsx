import { BarTitleSlot } from '../../../components/bar-title-slot';

// The slot for the home page (`/`). A catch-all does not match the root, and a
// slot keeps its old content on a client navigation when the new path has no
// match, so the root needs its own page.
export default function TitleSlotHome() {
  return <BarTitleSlot path={[]} />;
}
