import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../core/api.js';
import { formatDate } from '../core/format.js';
import { useAsync } from '../core/useAsync.js';
import { useClickOutside } from './ui.js';

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const menuRef = useClickOutside(() => setOpen(false));
  const notifications = useAsync(() => api.notifications(), []);
  useEffect(() => {
    const timer = window.setInterval(() => void notifications.reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [notifications.reload]);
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
        ◌{unread > 0 ? <b>{unread}</b> : null}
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
                onClick={() => void api.readAllNotifications().then(notifications.reload)}
              >
                Mark all read
              </button>
            ) : null}
          </header>
          {notifications.loading && !items.length ? (
            <p className="muted">Loading notifications…</p>
          ) : !items.length ? (
            <div className="state-card" role="status">
              <strong>No notifications</strong>
              <span>Approvals, access changes, and operator alerts will appear here.</span>
            </div>
          ) : (
            items.slice(0, 8).map((item) => (
              <Link
                key={item.id}
                className={item.status === 'UNREAD' ? 'unread' : ''}
                to={item.href ?? '#'}
                onClick={() => {
                  setOpen(false);
                  void api.readNotification(item.id).then(notifications.reload);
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