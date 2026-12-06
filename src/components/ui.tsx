import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export function Metric(props: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  hint?: string;
}) {
  return (
    <article className="metric" title={props.hint}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
      {props.note ? <small>{props.note}</small> : null}
    </article>
  );
}

export function SectionCard(props: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${props.className ?? ''}`.trim()}>
      <header className="panel-heading">
        <div>
          {props.eyebrow ? <p className="eyebrow">{props.eyebrow}</p> : null}
          <h2>{props.title}</h2>
          {props.description ? <p className="panel-description">{props.description}</p> : null}
        </div>
        {props.action}
      </header>
      {props.children}
    </section>
  );
}

export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireReason?: boolean;
  minReasonLength?: number;
  busy?: boolean;
  error?: string;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}) {
  const titleId = useId();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const minLength = props.minReasonLength ?? 8;
  const needsReason = props.requireReason !== false;
  const disabled =
    submitting ||
    props.busy ||
    (needsReason && reason.trim().length < minLength);

  useEffect(() => {
    if (!props.open) setReason('');
  }, [props.open]);

  if (!props.open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onClick={props.onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id={titleId}>{props.title}</h2>
        </header>
        <p className="modal-description">{props.description}</p>
        {props.children}
        {needsReason ? (
          <label>
            Business reason
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              placeholder="Explain why this change is required"
              autoFocus
            />
          </label>
        ) : null}
        {props.error ? <p className="form-error">{props.error}</p> : null}
        <footer>
          <button className="button secondary" type="button" onClick={props.onClose}>
            {props.cancelLabel ?? 'Cancel'}
          </button>
          <button
            className={`button ${props.danger ? 'danger' : 'primary'}`}
            type="button"
            disabled={disabled}
            onClick={() => {
              setSubmitting(true);
              void Promise.resolve(props.onConfirm(reason.trim())).finally(() =>
                setSubmitting(false),
              );
            }}
          >
            {props.confirmLabel ?? 'Confirm'}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function promptReason(
  message: string,
  options?: { minLength?: number },
): Promise<string | null> {
  const minLength = options?.minLength ?? 8;
  const value = window.prompt(message);
  if (value == null) return Promise.resolve(null);
  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    window.alert(`Please provide a clearer reason (at least ${minLength} characters).`);
    return Promise.resolve(null);
  }
  return Promise.resolve(trimmed);
}

export function TableToolbar(props: {
  children?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="table-toolbar">
      <div className="table-toolbar-filters">{props.children}</div>
      <div className="table-toolbar-meta">
        {props.summary}
        {props.actions}
      </div>
    </div>
  );
}

export function EmptyTable(props: { title: string; description: string; colSpan: number }) {
  return (
    <tr>
      <td colSpan={props.colSpan} className="table-empty">
        <strong>{props.title}</strong>
        <span>{props.description}</span>
      </td>
    </tr>
  );
}

export function PageTabs(props: {
  items: Array<{ id: string; label: string; href?: string; active?: boolean; onSelect?: () => void }>;
}) {
  return (
    <nav className="page-tabs" aria-label="Section tabs">
      {props.items.map((item) =>
        item.href ? (
          <a
            key={item.id}
            href={item.href}
            className={item.active ? 'active' : undefined}
            aria-current={item.active ? 'page' : undefined}
          >
            {item.label}
          </a>
        ) : (
          <button
            key={item.id}
            type="button"
            className={item.active ? 'active' : undefined}
            aria-current={item.active ? 'page' : undefined}
            onClick={item.onSelect}
          >
            {item.label}
          </button>
        ),
      )}
    </nav>
  );
}

export function useClickOutside(onOutside: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onOutside();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onOutside]);
  return ref;
}

export function HelpHint({ text }: { text: string }) {
  return (
    <span className="help-hint" title={text} aria-label={text}>
      ?
    </span>
  );
}
