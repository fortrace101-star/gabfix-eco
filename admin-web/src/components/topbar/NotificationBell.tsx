import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '../Icon';
import { cx } from '../../lib/format';
import type { InboxNotification } from '../../lib/notifications-inbox';
import type { PageId } from '../../types';
import { WebPushCard } from '../WebPushCard';

function inboxTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function notificationIcon(type: string): IconName {
  const prefix = type.split(':')[0].toLowerCase();
  if (prefix === 'support' || prefix === 'chat') return 'messages';
  if (prefix === 'payment') return 'payments';
  if (prefix === 'cash') return 'cash';
  if (prefix === 'job_cost') return 'spark';
  if (prefix === 'booking' || prefix === 'assignment' || prefix === 'quote' || prefix === 'inspection') return 'bookings';
  return 'bell';
}

export function NotificationBell({
  notifications,
  readNotifications,
  onReadNotification,
  onReadAll,
  serverNotifications,
  serverUnread,
  onOpenServerNotification,
  onReadAllServer,
  onNavigate,
}: {
  notifications: { id: string; title: string; detail: string; tone: 'warning' | 'danger' | 'success'; page: PageId }[];
  readNotifications: string[];
  onReadNotification: (id: string) => void;
  onReadAll: () => void;
  serverNotifications: InboxNotification[];
  serverUnread: number;
  onOpenServerNotification: (item: InboxNotification) => void;
  onReadAllServer: () => void;
  onNavigate: (page: PageId) => void;
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationTab, setNotificationTab] = useState<'unread' | 'all'>('unread');
  const notificationRef = useRef<HTMLDivElement>(null);
  const notificationButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!notificationsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!notificationRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotificationsOpen(false);
        notificationButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notificationsOpen]);

  const unreadItems = notifications.filter((item) => !readNotifications.includes(item.id));
  const attentionUnread = unreadItems.length;
  const unreadServerNotifications = serverNotifications.filter((item) => !item.read_at);

  return (
    <div className="notification-wrap" ref={notificationRef}>
      <button
        type="button"
        ref={notificationButtonRef}
        className={cx('icon-btn', notificationsOpen && 'is-active')}
        aria-label={`Notifications${serverUnread ? `, ${serverUnread} unread` : ''}${attentionUnread ? `, ${attentionUnread} need attention` : ''}`}
        aria-haspopup="dialog"
        aria-controls="notifications-popover"
        aria-expanded={notificationsOpen}
        onClick={() => setNotificationsOpen((open) => !open)}
      >
        <Icon name="bell" size={19} />
        {serverUnread ? <span className="notification-dot">{serverUnread > 99 ? '99+' : serverUnread}</span> : null}
        {attentionUnread ? <span className="notification-attention-dot" /> : null}
      </button>
      {notificationsOpen ? (
        <div
          className="notification-popover"
          id="notifications-popover"
          role="dialog"
          aria-label="Notifications"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setNotificationsOpen(false);
              notificationButtonRef.current?.focus();
            }
          }}
        >
          <div className="popover-head">
            <strong>Notifications</strong>
            <div className="tab-row" role="tablist" aria-label="Notification filter">
              <button
                type="button"
                role="tab"
                aria-selected={notificationTab === 'unread'}
                className={notificationTab === 'unread' ? 'tab active' : 'tab'}
                onClick={() => setNotificationTab('unread')}
              >
                Unread
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={notificationTab === 'all'}
                className={notificationTab === 'all' ? 'tab active' : 'tab'}
                onClick={() => setNotificationTab('all')}
              >
                All
              </button>
            </div>
            {serverUnread ? (
              <button type="button" className="text-btn" onClick={onReadAllServer}>
                Mark all read
              </button>
            ) : null}
          </div>
          {(() => {
            const visible =
              notificationTab === 'all' ? serverNotifications.slice(0, 50) : unreadServerNotifications.slice(0, 8);
            if (visible.length === 0) {
              return (
                <p className="notification-empty">
                  {serverNotifications.length === 0
                    ? 'No alerts yet. New bookings, payments and tickets appear here as they happen.'
                    : 'No new alerts. Everything here has been read.'}
                </p>
              );
            }
            return (
              <div className="notification-list">
                {visible.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={cx('notification-item', item.read_at ? 'read' : '')}
                    onClick={() => {
                      onOpenServerNotification(item);
                      setNotificationsOpen(false);
                    }}
                  >
                    <span className="search-result-icon">
                      <Icon name={notificationIcon(item.type)} size={14} />
                    </span>
                    <span>
                      <strong>{item.title}</strong>
                      <small>
                        {inboxTime(item.created_at)} · {item.body}
                      </small>
                    </span>
                  </button>
                ))}
                {notificationTab === 'all' ? (
                  <p className="notification-empty">Showing the latest {Math.min(serverNotifications.length, 50)}.</p>
                ) : null}
              </div>
            );
          })()}
          <div className="popover-head popover-head-sub">
            <strong>Needs attention</strong>
            {attentionUnread ? (
              <button type="button" className="text-btn" onClick={onReadAll}>
                Hide for now
              </button>
            ) : null}
          </div>
          {unreadItems.length === 0 ? (
            <p className="notification-empty">Nothing needs attention right now.</p>
          ) : (
            unreadItems.map((notification) => {
              return (
                <button
                  type="button"
                  key={notification.id}
                  className="notification-item"
                  onClick={() => {
                    onReadNotification(notification.id);
                    onNavigate(notification.page);
                    setNotificationsOpen(false);
                  }}
                >
                  <span className={cx('notification-mark', notification.tone)} />
                  <span>
                    <strong>{notification.title}</strong>
                    <small>{notification.detail}</small>
                  </span>
                </button>
              );
            })
          )}
          <div className="notification-webpush">
            <WebPushCard compact />
          </div>
          <button
            type="button"
            className="notification-footer"
            onClick={() => {
              onNavigate('settings');
              setNotificationsOpen(false);
            }}
          >
            Notification settings <Icon name="chevronRight" size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
}