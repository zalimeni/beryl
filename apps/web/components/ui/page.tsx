import type { ReactNode } from 'react';
import { cx } from '../../lib/ui/cx';

interface PageHeaderProps {
  title: string;
  /** At most one primary action, such as a link styled as `btn btn-primary`. */
  action?: ReactNode;
  /** Small content above the title, such as the logo on the sign-in page. */
  eyebrow?: ReactNode;
}

/** The aqua band at the top of a page: the title and one optional action. */
export function PageHeader({ title, action, eyebrow }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div className="page-header-inner">
        {eyebrow ? <div className="page-eyebrow">{eyebrow}</div> : null}
        <div className="page-header-row">
          <h1>{title}</h1>
          {action}
        </div>
      </div>
    </header>
  );
}

interface PageProps extends PageHeaderProps {
  /** A class for styles that belong to one feature. */
  className?: string;
  children: ReactNode;
}

/** The `main` landmark of a page: the header band, then the body. */
export function Page({ className, children, ...header }: PageProps) {
  return (
    <main className={cx('page', className)}>
      <PageHeader {...header} />
      <div className="page-body">{children}</div>
    </main>
  );
}
