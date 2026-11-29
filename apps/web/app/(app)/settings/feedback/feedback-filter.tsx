import Link from 'next/link';
import { FEEDBACK_STATUS_LABELS } from '../../../../lib/feedback/labels';
import { FEEDBACK_STATUSES, type FeedbackStatus } from '../../../../lib/feedback/validate';

/** The status filter: plain links, so it works without JavaScript and the back button works. */
export function FeedbackFilter({ current }: { current: FeedbackStatus | null }) {
  const choices = [
    { href: '/settings/feedback', label: 'All', active: current === null },
    ...FEEDBACK_STATUSES.map((status) => ({
      href: `/settings/feedback?status=${status}`,
      label: FEEDBACK_STATUS_LABELS[status],
      active: current === status,
    })),
  ];
  return (
    <nav aria-label="Filter by status">
      <ul className="feedback-filter">
        {choices.map((choice) => (
          <li key={choice.href}>
            <Link
              href={choice.href}
              className="feedback-filter-link"
              aria-current={choice.active ? 'true' : undefined}
            >
              {choice.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
