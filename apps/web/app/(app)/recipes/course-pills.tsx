import Link from 'next/link';
import { courseHref } from '../../../lib/recipes/filters';
import { COURSE_LABELS } from '../../../lib/recipes/options';
import type { RecipeCourse } from '../../../lib/recipes/types';

/**
 * A recipe's courses on its page. Each is a link to the list filtered by it.
 * Shows nothing when the recipe has no course.
 */
export function CoursePills({ courses }: { courses: readonly RecipeCourse[] }) {
  if (courses.length === 0) return null;
  return (
    <nav aria-label="Courses">
      <ul className="pill-row course-list" role="list">
        {courses.map((course) => (
          <li key={course}>
            <Link href={courseHref(course)} className="pill pill-plain tag-pill">
              {COURSE_LABELS[course]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
