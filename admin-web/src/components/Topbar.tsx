import { useEffect, useMemo, useRef, useState } from 'react';
import { canViewPage, roleLabel, type AdminUser } from '../lib/auth';
import { cx } from '../lib/format';
import type { LiveStatus } from '../lib/live';
import type { InboxNotification } from '../lib/notifications-inbox';
import type { Booking, Cleaner, Customer, PageId } from '../types';
import { Avatar } from './ui';
import { Icon, type IconName } from './Icon';
import { WebPushCard } from './WebPushCard';

/** Short "14:05" or "12 Dec, 14:05" label for an inbox row. */
function inboxTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Pick an icon for a server notification from its type string. */
function notificationIcon(type: string): IconName {
  const prefix = type.split(':')[0].toLowerCase();
  if (prefix === 'support' || prefix === 'chat') return 'messages';
  if (prefix === 'payment') return 'payments';
  if (prefix === 'cash') return 'cash';
  if (prefix === 'job_cost') return 'spark';
  if (prefix === 'booking' || prefix === 'assignment' || prefix === 'quote' || prefix === 'inspection') return 'bookings';
  return 'bell';
}

type SearchResult = { page: PageId; id?: string; label: string; meta: string; icon: IconName; group: string };

export type DateRange = 'Today' | 'Last 7 days' | 'Last 30 days';

export function Topbar({
  bookings,
  customers,
  cleaners,
  dateRange,
  onDateRange,
  onNavigate,
  onOpenRecord,
  notifications,
  readNotifications,
  onReadNotification,
  onReadAll,
  serverNotifications,
  serverUnread,
  onOpenServerNotification,
  onReadAllServer,
  live,
  user,
  onSignOut,
  onRefresh,
  showDateRange = true,
}: {
  live: LiveStatus;
  bookings: Booking[];
  customers: Customer[];
  cleaners: Cleaner[];
  dateRange: DateRange;
  onDateRange: (range: DateRange) => void;
  onNavigate: (page: PageId) => void;
  onOpenRecord?: (target: { page: PageId; id: string }) => void;
  user: AdminUser;
  onSignOut: () => void;
  onRefresh?: () => void;
  notifications: { id: string; title: string; detail: string; tone: 'warning' | 'danger' | 'success'; page: PageId }[];
  readNotifications: string[];
  onReadNotification: (id: string) => void;
  onReadAll: () => void;
  /** Server alerts from the notifications table (live, persisted read state). */
  serverNotifications: InboxNotification[];
  serverUnread: number;
  onOpenServerNotification: (item: InboxNotification) => void;
  onReadAllServer: () => void;
  /** Only report pages read the range, so the select stays off every other page. */
  showDateRange?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [notificationTab, setNotificationTab] = useState<'unread' | 'all'>('unread');
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const notificationButtonRef = useRef<HTMLButtonElement>(null);
  const identityRef = useRef<HTMLDivElement>(null);
  const identityButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!searchRef.current?.contains(event.target as Node)) setSearchOpen(false);
      if (!notificationRef.current?.contains(event.target as Node)) setNotificationsOpen(false);
      if (!identityRef.current?.contains(event.target as Node)) setIdentityOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setIdentityOpen(false);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const results = useMemo<SearchResult[]>(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const bookingResults = bookings
      .filter((booking) =>
        [booking.id, booking.customer, booking.service, booking.area]
          .join(' ')
          .toLowerCase()
          .includes(term),
      )
      .slice(0, 4)
      .map((booking) => ({
        page: 'bookings' as const,
        id: booking.id,
        label: `${booking.id} · ${booking.customer}`,
        meta: `${booking.service} · ${booking.area}`,
        icon: 'bookings' as const,
        group: 'Bookings',
      }));
    const customerResults = customers
      .filter((customer) =>
        [customer.name, customer.phone, customer.email].join(' ').toLowerCase().includes(term),
      )
      .slice(0, 3)
      .map((customer) => ({
        page: 'customers' as const,
        id: customer.id,
        label: customer.name,
        meta: `${customer.area} · ${customer.bookings} bookings`,
        icon: 'customers' as const,
        group: 'Customers',
      }));
    const cleanerResults = cleaners
      .filter((cleaner) => [cleaner.name, cleaner.area].join(' ').toLowerCase().includes(term))
      .slice(0, 3)
      .map((cleaner) => ({
        page: 'cleaners' as const,
        id: cleaner.id,
        label: cleaner.name,
        meta: `${cleaner.area} · ${cleaner.rating.toFixed(1)} rating`,
        icon: 'cleaners' as const,
        group: 'Cleaners',
      }));
    return [...bookingResults, ...customerResults, ...cleanerResults];
  }, [bookings, cleaners, customers, query]);

  // Keep the highlighted result in range when the list changes.
  useEffect(() => {
    if (results.length === 0) setActiveIndex(-1);
    else setActiveIndex((index) => (index >= 0 && index < results.length ? index : 0));
  }, [results]);

  // Alerts appear and disappear with the queues, so count the ones still unread
  // rather than assuming every stored id is still on the list.
  // A read alert leaves the drawer, so the popover lists unread alerts only.
  const unreadItems = notifications.filter((item) => !readNotifications.includes(item.id));
  const attentionUnread = unreadItems.length;
  // Read alerts leave the popover, so the list keeps only unread alerts.
  const unreadServerNotifications = serverNotifications.filter((item) => !item.read_at);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="global-search" ref={searchRef}>
          <Icon name="search" size={17} />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (query) {
                  setQuery('');
                  setActiveIndex(-1);
                } else {
                  setSearchOpen(false);
                }
                return;
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setSearchOpen(true);
                setActiveIndex((index) => {
                  if (results.length === 0) return -1;
                  return index < 0 ? 0 : Math.min(index + 1, results.length - 1);
                });
                return;
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((index) => (index <= 0 ? 0 : index - 1));
                return;
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                const item = activeIndex >= 0 ? results[activeIndex] : results[0];
                if (item) {
                  if (item.id && onOpenRecord) onOpenRecord({ page: item.page, id: item.id });
                  else onNavigate(item.page);
                  setQuery('');
                  setSearchOpen(false);
                  setActiveIndex(-1);
                }
                return;
              }
            }}
            role="combobox"
            aria-expanded={searchOpen && !!query.trim()}
            aria-controls="search-results"
            aria-activedescendant={
              searchOpen && activeIndex >= 0 && results[activeIndex]
                ? `search-result-${activeIndex}`
                : undefined
            }
            placeholder="Search bookings, customers, cleaners"
            aria-label="Search operations"
          />
          <kbd>{typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent) ? '⌘ K' : 'Ctrl K'}</kbd>
          {searchOpen && query.trim() ? (
            <div className="search-popover" id="search-results" role="listbox" aria-label="Search results">
              {results.length ? (
                <>
                  <p className="popover-label">{results.length} results</p>
                  {(['Bookings', 'Customers', 'Cleaners'] as const).map((group) => {
                    const groupResults = results.filter((result) => result.group === group);
                    if (!groupResults.length) return null;
                    return (
                      <div key={group}>
                        <p className="search-group-label">{group}</p>
                        {groupResults.map((result) => {
                          const globalIndex = results.indexOf(result);
                          const isActive = globalIndex === activeIndex;
                          return (
                          <button
                            type="button"
                            role="option"
                            id={`search-result-${globalIndex}`}
                            aria-selected={isActive}
                            key={`${result.page}-${result.label}`}
                            className={cx('search-result', isActive && 'search-result-active')}
                            onMouseEnter={() => setActiveIndex(globalIndex)}
                            onClick={() => {
                              if (result.id && onOpenRecord) onOpenRecord({ page: result.page, id: result.id });
                              else onNavigate(result.page);
                              setQuery('');
                              setSearchOpen(false);
                              setActiveIndex(-1);
                            }}
                          >
                            <span className="search-result-icon">
                              <Icon name={result.icon} size={16} />
                            </span>
                            <span>
                              <strong>{result.label}</strong>
                              <small>{result.meta}</small>
                            </span>
                            <Icon name="chevronRight" size={14} />
                          </button>
                        );
                      })}
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className="search-empty">
                  No matches for “{query.trim()}”. Try a booking ID, name or area.
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="topbar-right">
        {live === 'offline' ? (
          <button
            type="button"
            className={cx('live-pill', `live-${live}`)}
            onClick={() => onRefresh?.()}
            title="Realtime is unavailable; click to refresh"
          >
            <span className="live-dot" />
            Manual refresh
          </button>
        ) : (
          <span
            className={cx('live-pill', `live-${live}`)}
            title={
              live === 'live'
                ? 'Realtime is on: new bookings, payments and messages appear without refreshing'
                : 'Connecting to live updates…'
            }
          >
            <span className="live-dot" />
            {live === 'live' ? 'Live' : 'Connecting'}
          </span>
        )}
        {showDateRange ? (
          <label className="date-range">
            <Icon name="clock" size={15} />
            <span className="sr-only">Date range</span>
            <select
              value={dateRange}
              onChange={(event) => onDateRange(event.target.value as DateRange)}
              aria-label="Date range"
            >
              <option>Today</option>
              <option>Last 7 days</option>
              <option>Last 30 days</option>
            </select>
          </label>
        ) : null}

        <div className="notification-wrap" ref={notificationRef}>
          <button
            type="button"
            ref={notificationButtonRef}
            className={cx('icon-btn', notificationsOpen && 'is-active')}
            aria-label={`Notifications${serverUnread ? `, ${serverUnread} unread` : ''}${
              attentionUnread ? `, ${attentionUnread} need attention` : ''
            }`}
            aria-haspopup="dialog"
            aria-controls="notifications-popover"
            aria-expanded={notificationsOpen}
            onClick={() => setNotificationsOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setNotificationsOpen(false);
            }}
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
                  notificationTab === 'all'
                    ? serverNotifications.slice(0, 50)
                    : unreadServerNotifications.slice(0, 8);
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

        <div className="identity-menu" ref={identityRef}>
          <button
            type="button"
            ref={identityButtonRef}
            className="identity-button"
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-controls="identity-popover"
            aria-expanded={identityOpen}
            onClick={() => setIdentityOpen((open) => !open)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setIdentityOpen(false);
            }}
          >
            <Avatar name={user.name} tone="#C5E8D3" size="sm" />
            <span className="identity-copy">
              <strong>{user.name}</strong>
              <small>{roleLabel(user.role)}</small>
            </span>
            <Icon name="chevronDown" size={16} />
          </button>
          {identityOpen ? (
            <div
              className="identity-popover"
              id="identity-popover"
              role="menu"
              onKeyDown={(event) => {
                const items = Array.from(
                  identityRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
                );
                const current = items.indexOf(document.activeElement as HTMLButtonElement);
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setIdentityOpen(false);
                  identityButtonRef.current?.focus();
                  return;
                }
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  const next = current < 0 ? 0 : Math.min(current + 1, items.length - 1);
                  items[next]?.focus();
                  return;
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  const prev = current <= 0 ? items.length - 1 : current - 1;
                  items[prev]?.focus();
                  return;
                }
                if (event.key === 'Home') {
                  event.preventDefault();
                  items[0]?.focus();
                  return;
                }
                if (event.key === 'End') {
                  event.preventDefault();
                  items[items.length - 1]?.focus();
                  return;
                }
              }}
            >
              <div className="identity-popover-head">
                <strong>{user.name}</strong>
                <span>{user.email}</span>
              </div>
              {canViewPage('settings', user.role) ? (
                <button
                  type="button"
                  className="identity-action"
                  role="menuitem"
                  onClick={() => {
                    setIdentityOpen(false);
                    onNavigate('settings');
                  }}
                >
                  <Icon name="settings" size={16} /> Settings
                </button>
              ) : null}
              <button
                type="button"
                className="identity-action"
                role="menuitem"
                onClick={() => {
                  setIdentityOpen(false);
                  onNavigate('settings');
                }}
              >
                <Icon name="bell" size={16} /> Notification settings
              </button>
              <button
                type="button"
                className="identity-action"
                role="menuitem"
                onClick={() => {
                  setIdentityOpen(false);
                  onSignOut();
                }}
              >
                <Icon name="logout" size={16} /> Sign out
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
