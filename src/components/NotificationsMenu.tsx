import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../core/api.js';
import { formatDate } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { useClickOutside } from './ui.js';

function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 9.5a6 6 0 1 1 12 0c0 3.2.8 4.5 1.5 5.5H4.5C5.2 14 6 12.7 6 9.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M10 18.5a2 2 0 0 0 4 0"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const menuRef = useClickOutside(() => setOpen(false));
  const notifications = useAsync(() => api.notifications(), [], { pollMs: 30_000 });
  const items = Array.isArray(notifications.data) ? notifications.data : [];
  const unread = items.filter(({ status }) => status === 'UNREAD').length;

  return (
    <div className="notification-menu" ref={menuRef}>
      <button
        className="icon-control"
        type="button"
        aria-expanded={open}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        onClick={() => setOpen((value) => !value)}
      >
        <BellIcon />
        {unread > 0 ? <b>{unread}</b> : null}
      </button>
      {open ? (
        <div className="notification-popover" role="dialog" aria-label="Notifications">
          <header>
            <div>
              <strong>Notifications</strong>
              <small>
                {notifications.loading
                  ? 'Updating…'
                  : unread
                    ? `${unread} unread`
                    : 'All caught up'}
              </small>
            </div>
            {unread > 0 ? (
              <button
                className="text-link"
                type="button"
                onClick={() =>
                  void api
                    .readAllNotifications()
                    .then(() => notifications.reload({ soft: true }))
                }
              >
                Mark all read
              </button>
            ) : null}
          </header>
          {notifications.loading && !items.length ? (
            <p className="muted">Loading notifications…</p>
          ) : !items.length ? (
            <div className="empty-state empty-state--compact" role="status">
              <div className="empty-state-icon" aria-hidden="true">
                <BellIcon />
              </div>
              <strong>No notifications yet</strong>
              <span>Approvals, access changes, and operator alerts will show up here.</span>
            </div>
          ) : (
            items.slice(0, 8).map((item) => (
              <Link
                key={item.id}
                className={item.status === 'UNREAD' ? 'unread' : ''}
                to={item.href ?? '#'}
                onClick={() => {
                  setOpen(false);
                  void api
                    .readNotification(item.id)
                    .then(() => notifications.reload({ soft: true }));
                }}
              >
                <strong>{item.title}</strong>
                <span>{item.message}</span>
                <small>{formatDate(item.createdAt)}</small>
              </Link>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
