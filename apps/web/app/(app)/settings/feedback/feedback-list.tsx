import { Pill } from '../../../../components/ui/pill';
import Link from 'next/link';
import { FEEDBACK_KIND_LABELS, FEEDBACK_STATUS_LABELS } from '../../../../lib/feedback/labels';
import { FEEDBACK_PAGE_SIZE, type FeedbackList as Loaded } from '../../../../lib/feedback/types';
import { formatSince } from '../../../../lib/groceries/format';
import { FeedbackData } from './feedback-data';
import { TriageForm } from './triage-form';

/**
 * The feedback list. The text is untrusted: it is drawn as plain text inside a
 * paragraph (React escapes it), never as markup, a link, or an instruction.
 */
export function FeedbackList(props: {
  list: Loaded;
  canTriage: boolean;
  filtered: boolean;
  now: Date;
}) {
  const { items, more, senders } = props.list;
  if (items.length === 0) {
    return (
      <div className="empty">
        <p>{props.filtered ? 'No feedback with that status.' : 'No feedback yet.'}</p>
      </div>
    );
  }
  return (
    <>
      <ul className="settings-list">
        {items.map((item) => {
          const sender = item.created_by ? senders.get(item.created_by) : undefined;
          return (
            <li key={item.id} className="settings-item card feedback-item">
              <p className="feedback-meta">
                <Pill>{FEEDBACK_STATUS_LABELS[item.status]}</Pill>
                {FEEDBACK_KIND_LABELS[item.kind] ? (
                  <Pill>{FEEDBACK_KIND_LABELS[item.kind]}</Pill>
                ) : null}
                {item.issue_number !== null ? <span>Issue #{item.issue_number}</span> : null}
                <time dateTime={item.created_at}>{formatSince(item.created_at, props.now)}</time>
              </p>
              <p className="feedback-text">{item.body}</p>
              {item.kind !== 'general' ? (
                <p className="hint">
                  {item.recipe_id ? (
                    <>
                      Recipe: <Link href={`/recipes/${item.recipe_id}`}>{item.recipe_title}</Link>
                    </>
                  ) : (
                    'No single recipe, or the recipe was deleted.'
                  )}
                </p>
              ) : null}
              {item.kind !== 'general' ? <FeedbackData id={item.id} /> : null}
              <p className="hint">
                From {sender ?? 'a member'} on <code>{item.page_path}</code>
                {item.app_version ? <> (version {item.app_version})</> : null}
              </p>
              {props.canTriage ? (
                <TriageForm id={item.id} status={item.status} issueNumber={item.issue_number} />
              ) : null}
            </li>
          );
        })}
      </ul>
      {more ? (
        <p className="hint">
          Showing the newest {FEEDBACK_PAGE_SIZE}. Triage some, or filter by status, to see the
          rest.
        </p>
      ) : null}
    </>
  );
}
