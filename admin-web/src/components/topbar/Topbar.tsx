import { LiveStatus } from './LiveStatus';
import { GlobalSearch } from './GlobalSearch';
import { NotificationBell } from './NotificationBell';
import { AccountMenu } from './AccountMenu';
import { Icon } from '../Icon';
import type { LiveStatus as LiveStatusType } from '../../lib/live';
import type { AdminUser } from '../../lib/auth';
import type { InboxNotification } from '../../lib/notifications-inbox';
import type { Booking, Cleaner, Customer, PageId } from '../../types';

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
  live: LiveStatusType;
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
  serverNotifications: InboxNotification[];
  serverUnread: number;
  onOpenServerNotification: (item: InboxNotification) => void;
  onReadAllServer: () => void;
  showDateRange?: boolean;
}) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <GlobalSearch bookings={bookings} customers={customers} cleaners={cleaners} onNavigate={onNavigate} onOpenRecord={onOpenRecord} />
      </div>

      <div className="topbar-right">
        <LiveStatus live={live} onRefresh={onRefresh} />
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

        <NotificationBell
          notifications={notifications}
          readNotifications={readNotifications}
          onReadNotification={onReadNotification}
          onReadAll={onReadAll}
          serverNotifications={serverNotifications}
          serverUnread={serverUnread}
          onOpenServerNotification={onOpenServerNotification}
          onReadAllServer={onReadAllServer}
          onNavigate={onNavigate}
        />

        <AccountMenu user={user} onSignOut={onSignOut} onNavigate={onNavigate} />
      </div>
    </header>
  );
}
