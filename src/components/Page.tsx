import type { ReactNode } from 'react';

export function Page({
  eyebrow,
  title,
  description,
  action,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="page">
      <header className="page-heading">
        <div className="page-heading-copy">
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h1>{title}</h1>
          {description ? <p className="page-description">{description}</p> : null}
        </div>
        {action ? <div className="page-heading-actions">{action}</div> : null}
      </header>
      <div className="page-body">{children}</div>
    </section>
  );
}
