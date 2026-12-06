import type { ReactNode } from 'react';

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="state-card" role="status">
      <span className="spinner" aria-hidden="true" />
      <div>
        <strong>{label}</strong>
        <span>Fetching the latest records from Pepsa services…</span>
      </div>
    </div>
  );
}

export function ErrorState({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="state-card state-card--error" role="alert">
      <strong>We couldn’t load this view</strong>
      <span>{error.message}</span>
      {retry ? (
        <button className="button secondary" type="button" onClick={retry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: { label: string; onClick?: () => void; href?: string };
  icon?: ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      <div className="empty-state-icon" aria-hidden="true">
        {icon ?? '◇'}
      </div>
      <strong>{title}</strong>
      <span>{description}</span>
      {action?.href ? (
        <a className="button secondary" href={action.href}>
          {action.label}
        </a>
      ) : null}
      {action?.onClick ? (
        <button className="button secondary" type="button" onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

export function PermissionDeniedState() {
  return (
    <div className="state-card state-card--error" role="alert">
      <strong>Permission denied</strong>
      <span>
        Your account is not authorized for this view. Request the required scoped role from an
        access manager, or open Home to see products you can access.
      </span>
    </div>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const normalized = value || 'unknown';
  return (
    <span className={`status status--${normalized.toLowerCase().replaceAll('_', '-')}`}>
      {normalized.replaceAll('_', ' ')}
    </span>
  );
}

export function SkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="metric-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <article className="metric metric--skeleton" key={index}>
          <span />
          <strong />
          <small />
        </article>
      ))}
    </div>
  );
}
