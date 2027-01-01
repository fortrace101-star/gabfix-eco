import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import logoUrl from './assets/gabfix-logo.png';
import { Icon } from './components/Icon';
import { Login } from './components/Login';
import { Sidebar } from './components/Sidebar';
import { Topbar, type DateRange } from './components/Topbar';
import { PwaPrompts } from './components/PwaPrompts';
import { Toast } from './components/ui';
import { initialPromos, initialRateCard, initialSettings, TODAY } from './data';
import { canViewPage, isOwnerRoute, restoreSession, signOut, type AdminUser } from './lib/auth';
import { PAGE_LABELS as pageTitles } from './lib/pages';
import { TeamPage } from './pages/Team';
import { subscribeToOperations, subscribeToSupport, type LiveStatus } from './lib/live';
import { staffApi } from './lib/staff-api';
import { setTechnicianPhoto, uploadTechnicianPhoto } from './lib/technician-photo';
import { formatShortDate } from './lib/format';
import { buildDeskNotifications } from './lib/notifications';
import {
  pageForNotification,
  supportFocusForNotification,
  type SupportFocus,
} from './lib/notification-routes';
import { useServerNotifications, type InboxNotification } from './lib/notifications-inbox';
import { cancelStaffBooking } from './lib/approvals';
import { rescheduleStaffBooking } from './lib/booking-actions';
import { disableWebPush, onServiceWorkerMessage } from './lib/webPush';
import { loadNavBadges, type NavBadges } from './lib/nav-badges';
import { withNames } from './lib/names';
import {
  approveCashHandover,
  assignBookingTeam,
  confirmCashHandover,
  createPromoCode,
  loadConsoleData,
  saveOperationsSettings,
  saveRateCard,
  setPromoActive,
  setTechnicianActive,
  verifyTechnician,
  setPromoOnDashboard,
  type NewPromoInput,
} from './lib/queries';
import { ApprovalsPage } from './pages/Approvals';
import { AuditPage } from './pages/Audit';
import { BookingsPage } from './pages/Bookings';
import { CataloguePage } from './pages/Catalogue';
import { ChatArchivePage } from './pages/ChatArchive';
import { QuotesPage } from './pages/Quotes';
import { CashPage } from './pages/Cash';
import { CostsPage } from './pages/Costs';
import { SupportPage } from './pages/Support';
import { CleanersPage } from './pages/Cleaners';
import { CustomersPage } from './pages/Customers';
import { FormsPage } from './pages/Forms';
import { Overview } from './pages/Overview';
import { PaymentsPage } from './pages/Payments';
import { PromosPage } from './pages/Promos';
import { ReportsPage } from './pages/Reports';
import { ReviewsPage } from './pages/Reviews';
import { ServicesPage } from './pages/Services';
import { SettingsPage } from './pages/Settings';
import type {
  Booking,
  CashCollection,
  Cleaner,
  Customer,
  OperationsSettings,
  PageId,
  Payment,
  PendingHandover,
  Promo,
  RateCard,
} from './types';

const pages: PageId[] = [
  'overview',
  'bookings',
  'approvals',
  'quotes',
  'payments',
  'cash',
  'customers',
  'cleaners',
  'catalogue',
  'support',
  'chat-archive',
  'costs',
  'services',
  'forms',
  'promos',
  'reports',
  'reviews',
  'audit',
  'settings',
  'team',
];

/** Pages where the extra width matters, so the sidebar starts as an icon rail. */
const COLLAPSE_PAGES: PageId[] = ['forms'];

type SidebarPref = 'auto' | 'expanded' | 'collapsed';

const readSidebarPref = (): SidebarPref => {
  try {
    const stored = localStorage.getItem('gabfix.sidebar');
    return stored === 'expanded' || stored === 'collapsed' ? stored : 'auto';
  } catch {
    return 'auto';
  }
};

const pageFromHash = (): PageId => {
  const candidate = window.location.hash.replace(/^#\/?/, '') as PageId;
  return pages.includes(candidate) ? candidate : 'overview';
};

export default function App() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [dateRange, setDateRange] = useState<DateRange>('Last 7 days');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  /** Bumped on a realtime change so pages that load their own data reload too. */
  const [liveTick, setLiveTick] = useState(0);
  const [live, setLive] = useState<LiveStatus>('connecting');
  const [sidebarPref, setSidebarPref] = useState<SidebarPref>(readSidebarPref);
  /** Ticket or conversation opened from Customers or a notification; consumed once. */
  const [supportFocus, setSupportFocus] = useState<SupportFocus | null>(null);
  /** Generic focus hand-off (search/notifications open an exact record); consumed once. */
  const [focus, setFocus] = useState<{ page: PageId; id: string } | null>(null);
  /** Bumped by the support-only realtime channel (no full console reload). */
  const [supportTick, setSupportTick] = useState(0);
  /** Support items needing a reply, for the browser tab title. */
  const [supportNeedsReply, setSupportNeedsReply] = useState(0);
  /** Server notifications for the bell (live inserts, persisted read state). */
  const inbox = useServerNotifications(user?.id ?? null);

  const collapsed =
    sidebarPref === 'collapsed' || (sidebarPref === 'auto' && COLLAPSE_PAGES.includes(page));

  // The manual choice wins everywhere and survives a reload; 'auto' only follows the page.
  const toggleSidebar = () => {
    const next: SidebarPref = collapsed ? 'expanded' : 'collapsed';
    setSidebarPref(next);
    try {
      localStorage.setItem('gabfix.sidebar', next);
    } catch {
      // Private mode: the choice lasts for this session only.
    }
  };

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [cleaners, setCleaners] = useState<Cleaner[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [cash, setCash] = useState<CashCollection[]>([]);
  const [pendingHandovers, setPendingHandovers] = useState<PendingHandover[]>([]);
  const [promos, setPromos] = useState<Promo[]>(initialPromos);
  const [rateCard, setRateCard] = useState<RateCard>(initialRateCard);
  const [settings, setSettings] = useState<OperationsSettings>(initialSettings);
  const [readNotifications, setReadNotifications] = useState<string[]>([]);
  const [navBadges, setNavBadges] = useState<NavBadges>({});



  // The bell reflects what is actually waiting, not a sample list. The owner's
  // alert toggles decide whether the two optional groups appear.
  const notifications = useMemo(
    () =>
      buildDeskNotifications({
        bookings,
        payments,
        cash,
        pendingHandovers,
        settings,
        today: TODAY,
      }),
    [bookings, payments, cash, pendingHandovers, settings],
  );

  const notify = useCallback((message: string) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const refresh = useCallback(async () => {
    setLoadingData(true);
    try {
      // Queue counts are for the nav, not the page, so a failure there must not block
      // the console from loading.
      const [data, badges] = await Promise.all([
        loadConsoleData(),
        loadNavBadges().catch(() => ({}) as NavBadges),
      ]);
      setBookings(data.bookings);
      setCleaners(data.cleaners);
      setCustomers(data.customers);
      setPayments(data.payments);
      setCash(data.cash);
      setPendingHandovers(data.pendingHandovers);
      setPromos(data.promos);
      setRateCard(data.rateCard);
      setSettings(data.settings);
      setNavBadges(badges);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not read the operations data.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    restoreSession()
      .then((restored) => {
        if (!cancelled) setUser(restored);
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (user) void refresh();
  }, [user, refresh]);

  // The desk acts in other apps; reload instead of making someone press refresh.
  useEffect(() => {
    if (!user) return;
    const stop = subscribeToOperations(() => {
      setLiveTick((value) => value + 1);
      void refresh();
    }, setLive);
    return stop;
  }, [user, refresh]);

  // Support has its own channel so a customer message only refreshes Support
  // and the sidebar badge.
  useEffect(() => {
    if (!user) return;
    const stop = subscribeToSupport(() => {
      setSupportTick((value) => value + 1);
      void loadNavBadges()
        .then(setNavBadges)
        .catch(() => undefined);
    });
    return stop;
  }, [user]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // New alerts pop up briefly like the client app's notification banner and
  // clear themselves after six seconds (or sooner when dismissed or opened).
  const incomingNotification = inbox.incoming;
  const dismissIncomingNotification = inbox.dismissIncoming;
  useEffect(() => {
    if (!incomingNotification) return;
    const timer = window.setTimeout(() => dismissIncomingNotification(), 6000);
    return () => window.clearTimeout(timer);
  }, [incomingNotification, dismissIncomingNotification]);

  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const count =
      page === 'support' && supportNeedsReply > 0 ? `(${supportNeedsReply}) ` : '';
    document.title = `${count}${pageTitles[page]} · Gabfix Operations`;
  }, [page, supportNeedsReply]);

  const navigate = useCallback((next: PageId) => {
    setPage(next);
    if (window.location.hash !== `#/${next}`) window.location.hash = `#/${next}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openServerNotification = useCallback(
    (item: InboxNotification) => {
      inbox.markRead(item.id);
      const data = item.data ?? { type: item.type };
      const supportFocus = supportFocusForNotification(data);
      if (supportFocus) setSupportFocus(supportFocus);
      const target = pageForNotification(data);
      if (target) {
        if (target.focus) setFocus(target.focus);
        navigate(target.page);
      }
    },
    [inbox.markRead, navigate],
  );

  // A push notification click focuses this tab and posts its route; open the
  // page that answers it and mark the alert read.
  useEffect(() => {
    return onServiceWorkerMessage({
      onNotificationClick: (data) => {
        const supportFocus = supportFocusForNotification(data);
        if (supportFocus) setSupportFocus(supportFocus);
        const target = pageForNotification(data);
        if (target) {
          if (target.focus) setFocus(target.focus);
          navigate(target.page);
        }
        const id = typeof data.notificationId === 'string' ? data.notificationId : null;
        if (id) inbox.markRead(id);
      },
    });
  }, [navigate, inbox.markRead]);

  const openChat = useCallback(
    (conversationId: string) => {
      setSupportFocus({ kind: 'chat', id: conversationId });
      navigate('support');
    },
    [navigate],
  );

  const openRecord = useCallback(
    (target: { page: PageId; id: string }) => {
      setFocus(target);
      navigate(target.page);
    },
    [navigate],
  );

  const assignBooking = async (bookingId: string, leadId: string, helperIds: string[]) => {
    const lead = cleaners.find((item) => item.id === leadId);
    const names = [lead?.name, ...helperIds.map((id) => cleaners.find((c) => c.id === id)?.name).filter(Boolean)]
      .filter(Boolean)
      .join(', ');
    try {
      await assignBookingTeam(bookingId, leadId, helperIds);
      await refresh();
      notify(names ? `${names} assigned to ${bookingId}.` : `${bookingId} updated.`);
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      const nameById = new Map(cleaners.map((c) => [c.id.toLowerCase(), c.name]));
      notify(raw ? `Assignment failed: ${withNames(raw, nameById)}` : 'Assignment failed.');
    }
  };

  /** Admin and manager can reschedule a booking from the details drawer. */
  const rescheduleBooking = async (bookingId: string, dateISO: string, startTime: string) => {
    await rescheduleStaffBooking(bookingId, dateISO, startTime);
    await refresh();
    notify(`${bookingId} rescheduled to ${formatShortDate(dateISO)} at ${startTime}.`);
  };

  /** Admin and manager can cancel a booking; the RPC writes the status history. */
  const cancelBooking = async (bookingId: string, reason: string) => {
    await cancelStaffBooking(bookingId, reason, '');
    await refresh();
    notify(`${bookingId} cancelled.`);
  };

  /** Approving is what finally counts a technician's handover against their cash due. */
  const approveHandover = async (id: string) => {
    const handover = pendingHandovers.find((item) => item.id === id);
    try {
      await approveCashHandover(id);
      await refresh();
      notify(
        handover
          ? `${handover.cleaner}'s handover approved · ${handover.amount.toLocaleString('en-UG')} UGX.`
          : 'Handover approved.',
      );
    } catch (error) {
      notify(error instanceof Error ? `Approval failed: ${error.message}` : 'Approval failed.');
    }
  };

  const markRemitted = async (id: string) => {
    const entry = cash.find((item) => item.id === id);
    if (!entry || !user) return;
    try {
      await confirmCashHandover(entry.cleanerId, entry.amountDue);
      await refresh();
      notify(
        `${entry.cleaner} marked remitted · ${entry.amountDue.toLocaleString('en-UG')} UGX.`,
      );
    } catch (error) {
      notify(error instanceof Error ? `Handover failed: ${error.message}` : 'Handover failed.');
    }
  };

  const resolveDispute = (id: string) => {
    const entry = cash.find((item) => item.id === id);
    setCash((current) =>
      current.map((item) => (item.id === id ? { ...item, dispute: undefined } : item)),
    );
    if (entry) {
      setCleaners((current) =>
        current.map((cleaner) =>
          cleaner.id === entry.cleanerId ? { ...cleaner, cashDispute: undefined } : cleaner,
        ),
      );
      notify(`${entry.cleaner}'s cash dispute was resolved.`);
    }
  };

  // Neither action has a provider/ledger behind it yet, so say so instead of
  // painting a payment row “Received” in memory.
  const retryPayment = (id: string) => {
    const payment = payments.find((item) => item.id === id);
    notify(
      payment
        ? `Retry for ${payment.bookingId} is not connected — the aggregator has no re-authorise route in this build.`
        : 'Retry is not connected yet.',
    );
  };

  // Pending and failed rows are gateway intents, so the provider can be asked again.
  // Settled ledger rows have nothing to reconcile.
  const reconcilePayment = async (id: string) => {
    const payment = payments.find((item) => item.id === id);
    if (!payment || (payment.status !== 'Pending' && payment.status !== 'Failed')) {
      notify('Only a pending or failed payment can be reconciled.');
      return;
    }
    try {
      const state = await staffApi.reconcilePaymentIntent(id);
      await refresh();
      notify(
        state.intent.status === 'paid'
          ? `${payment.bookingId} is now confirmed paid.`
          : `The provider still reports ${payment.bookingId} as ${state.intent.status}.`,
      );
    } catch (error) {
      notify(
        error instanceof Error ? `Reconcile failed: ${error.message}` : 'Reconcile failed.',
      );
    }
  };

  const toggleAvailability = async (id: string) => {
    const cleaner = cleaners.find((item) => item.id === id);
    if (!cleaner) return;
    try {
      await setTechnicianActive(id, !cleaner.available);
      await refresh();
      notify(`${cleaner.name} is now ${cleaner.available ? 'off duty' : 'available'}.`);
    } catch (error) {
      notify(
        error instanceof Error
          ? `Availability not changed: ${error.message}`
          : 'Availability not changed.',
      );
    }
  };

  const changeCleanerPhoto = async (id: string, file: File) => {
    const cleaner = cleaners.find((item) => item.id === id);
    const path = await uploadTechnicianPhoto(file);
    await setTechnicianPhoto(id, path);
    await refresh();
    notify(cleaner ? `${cleaner.name}'s photo was updated.` : 'Photo updated.');
  };

  const verifyCleaner = async (id: string) => {
    const cleaner = cleaners.find((item) => item.id === id);
    try {
      await verifyTechnician(id);
      await refresh();
      notify(cleaner ? `${cleaner.name} verified.` : 'Cleaner verified.');
    } catch (error) {
      notify(
        error instanceof Error ? `Verification failed: ${error.message}` : 'Verification failed.',
      );
    }
  };

  const togglePromo = async (id: string) => {
    const promo = promos.find((item) => item.id === id);
    if (!promo) return;
    try {
      await setPromoActive(id, !promo.active);
      await refresh();
      notify(`${promo.code} ${promo.active ? 'paused' : 'activated'}.`);
    } catch (error) {
      notify(error instanceof Error ? `Promo update failed: ${error.message}` : 'Promo update failed.');
    }
  };

  const togglePromoDashboard = async (id: string) => {
    const promo = promos.find((item) => item.id === id);
    if (!promo) return;
    try {
      await setPromoOnDashboard(id, !promo.showOnDashboard);
      await refresh();
      notify(
        `${promo.code} ${promo.showOnDashboard ? 'removed from' : 'added to'} the app home carousel.`,
      );
    } catch (error) {
      notify(error instanceof Error ? `Promo update failed: ${error.message}` : 'Promo update failed.');
    }
  };

  const createPromo = async (promo: NewPromoInput) => {
    try {
      await createPromoCode(promo);
      await refresh();
      notify(`${promo.code} is now live.`);
    } catch (error) {
      notify(error instanceof Error ? `Could not create promo: ${error.message}` : 'Could not create promo.');
    }
  };

  const persistRateCard = async (next: RateCard) => {
    try {
      await saveRateCard(next);
      setRateCard(next);
      notify('Rate card saved.');
    } catch (error) {
      notify(error instanceof Error ? `Rate card not saved: ${error.message}` : 'Rate card not saved.');
      throw error;
    }
  };

  const persistSettings = async (next: OperationsSettings) => {
    try {
      await saveOperationsSettings(next);
      setSettings(next);
      notify('Operations settings saved.');
    } catch (error) {
      notify(
        error instanceof Error ? `Settings not saved: ${error.message}` : 'Settings not saved.',
      );
      throw error;
    }
  };

  const handleSignOut = () => {
    // This browser stops receiving alerts for the account that is leaving.
    void disableWebPush();
    void signOut();
    setUser(null);
    setBookings([]);
    setCleaners([]);
    setCustomers([]);
    setPayments([]);
    setCash([]);
    setPendingHandovers([]);
  };

  if (restoring) {
    return (
      <div className="auth-loading">
        <section className="auth-card">
          <p className="auth-eyebrow">Gabfix Operations</p>
          <h1>Loading…</h1>
          <p className="page-subtitle">Checking your session.</p>
        </section>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Login onSignedIn={setUser} />
        <PwaPrompts />
      </>
    );
  }

  return (
    <>
      <PwaPrompts />
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to content
      </a>
      <div className={collapsed ? 'app is-collapsed' : 'app'}>
        <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={toggleSidebar}
        active={page}
        onNavigate={navigate}
        role={user.role}
        badges={{
          ...navBadges,
          // Confirmed bookings (not completed ones) need dispatch attention.
          bookings: bookings.filter((booking) => booking.status === 'Confirmed').length,
          cash: cash.filter((entry) => !entry.remitted).length,
        }}
        live={live}
      />
      <div className="main">
        <Topbar
          bookings={bookings}
          customers={customers}
          cleaners={cleaners}
          dateRange={dateRange}
          onDateRange={setDateRange}
          onNavigate={navigate}
          onOpenRecord={openRecord}
          user={user}
          onSignOut={handleSignOut}
          notifications={notifications}
          readNotifications={readNotifications}
          onReadNotification={(id) => {
            setReadNotifications((current) =>
              current.includes(id) ? current : [...current, id],
            );
          }}
          onReadAll={() => setReadNotifications(notifications.map((item) => item.id))}
          serverNotifications={inbox.rows}
          serverUnread={inbox.unread}
          onOpenServerNotification={openServerNotification}
          onReadAllServer={inbox.markAllRead}
          live={live}
          onRefresh={() => void refresh()}
          showDateRange={false}
        />
        <main className="page-wrap" id="main-content" tabIndex={-1}>
          {loadError ? (
            <section className="card restricted" role="alert">
              <h2>Could not load operations data</h2>
              <p>{loadError}</p>
              <button type="button" className="btn btn-primary" onClick={() => void refresh()}>
                Try again
              </button>
            </section>
          ) : null}
          {loadingData && !loadError ? (
            <p className="page-loading" role="status">
              Loading the latest data…
            </p>
          ) : null}
          {page === 'overview' ? (
            <Overview
              bookings={bookings}
              cleaners={cleaners}
              cash={cash}
              payments={payments}
              pendingHandovers={pendingHandovers}
              dateRange={dateRange}
              onDateRange={setDateRange}
              userName={user.name}
              role={user.role}
              settings={settings}
              focus={focus}
              onFocusHandled={() => setFocus(null)}
              loading={loadingData}
              refreshKey={liveTick}
              onNavigate={navigate}
              onOpenBooking={(bookingId) => openRecord({ page: 'bookings', id: bookingId })}
              onAssign={(bookingId, cleanerId) => assignBooking(bookingId, cleanerId, [])}
              activity={inbox.rows}
              notify={notify}
            />
          ) : null}
          {page === 'bookings' ? (
            <BookingsPage
              bookings={bookings}
              cleaners={cleaners}
              focus={focus}
              onFocusHandled={() => setFocus(null)}
              onAssign={assignBooking}
              canManage={user.role === 'admin' || user.role === 'operations'}
              onReschedule={rescheduleBooking}
              onCancel={cancelBooking}
              onCreated={() => {
                void refresh();
              }}
              notify={notify}
            />
          ) : null}
          {page === 'approvals' ? (
            <ApprovalsPage user={user} notify={notify} refreshKey={liveTick} />
          ) : null}
          {page === 'payments' ? (
            <PaymentsPage
              payments={payments}
              bookings={bookings}
              onRetry={retryPayment}
              onReconcile={reconcilePayment}
              notify={notify}
            />
          ) : null}
          {page === 'cash' ? (
            <CashPage
              cash={cash}
              cleaners={cleaners}
              pendingHandovers={pendingHandovers}
              reminderHours={settings.cashReminderHours}
              onApproveHandover={approveHandover}
              onMarkRemitted={markRemitted}
              onResolveDispute={resolveDispute}
              notify={notify}
            />
          ) : null}
          {page === 'customers' ? (
            <CustomersPage
              customers={customers}
              bookings={bookings}
              notify={notify}
              onOpenChat={openChat}
              focus={focus}
              onFocusHandled={() => setFocus(null)}
            />
          ) : null}
          {page === 'cleaners' ? (
            <CleanersPage
              cleaners={cleaners}
              bookings={bookings}
              onToggleAvailability={(id) => void toggleAvailability(id)}
              onVerify={(id) => void verifyCleaner(id)}
              onSetPhoto={changeCleanerPhoto}
              notify={notify}
              focus={focus}
              onFocusHandled={() => setFocus(null)}
            />
          ) : null}
          {page === 'catalogue' ? <CataloguePage notify={notify} userId={user.id} /> : null}
          {page === 'quotes' ? (
            <QuotesPage user={user} notify={notify} refreshKey={liveTick} />
          ) : null}
          {page === 'support' ? (
            <SupportPage
              notify={notify}
              refreshKey={supportTick}
              focus={supportFocus}
              onFocusHandled={() => setSupportFocus(null)}
              onNeedsReplyCount={setSupportNeedsReply}
            />
          ) : null}
          {page === 'chat-archive' ? (
            canViewPage('chat-archive', user.role) ? (
              <ChatArchivePage notify={notify} />
            ) : (
              <section className="card restricted" role="alert">
                <h2>Chat Archive is owner-only</h2>
                <p>Ask an owner to download completed job conversations.</p>
              </section>
            )
          ) : null}
          {page === 'costs' ? (
            <CostsPage role={user.role} notify={notify} refreshKey={liveTick} />
          ) : null}
          {page === 'services' ? (
            <ServicesPage rateCard={rateCard} onSave={persistRateCard} />
          ) : null}
          {page === 'forms' ? <FormsPage user={user} notify={notify} /> : null}
          {page === 'promos' ? (
            <PromosPage
              promos={promos}
              onToggle={(id) => void togglePromo(id)}
              onToggleDashboard={(id) => void togglePromoDashboard(id)}
              onCreate={(promo) => void createPromo(promo)}
              notify={notify}
            />
          ) : null}
          {page === 'reports' ? (
            <ReportsPage
              bookings={bookings}
              payments={payments}
              cash={cash}
              customers={customers}
              cleaners={cleaners}
              notify={notify}
            />
          ) : null}
          {page === 'reviews' ? (
            <ReviewsPage notify={notify} />
          ) : null}
          {page === 'audit' ? (
            canViewPage('audit', user.role) ? (
              <AuditPage notify={notify} />
            ) : (
              <section className="card restricted" role="alert">
                <h2>The audit log is owner-only</h2>
                <p>
                  Ask an owner to check who changed a booking, payment or profile. Your role can
                  still open the page it happened on.
                </p>
              </section>
            )
          ) : null}
          {page === 'settings' ? (
            canViewPage('settings', user.role) ? (
              <SettingsPage settings={settings} user={user} onSave={persistSettings} />
            ) : (
              <section className="card restricted" role="alert">
                <h2>Settings is owner-only</h2>
                <p>
                  Ask an owner to change operations settings. Bookings, payments and the
                  catalogue are still available to your role.
                </p>
              </section>
            )
          ) : null}
          {page === 'team' ? (
            isOwnerRoute('team') && canViewPage('team', user.role) ? (
              <TeamPage user={user} />
            ) : (
              <section className="card restricted" role="alert">
                <h2>Team access is owner-only</h2>
                <p>
                  Only an owner can view and manage staff access codes. Ask an owner to open
                  the Team access page.
                </p>
              </section>
            )
          ) : null}
        </main>
          <Toast message={toast} />
          {incomingNotification ? (
            <div className="notification-toast" role="status" aria-live="polite">
              <button
                type="button"
                className="notification-toast-main"
                onClick={() => {
                  openServerNotification(incomingNotification);
                  dismissIncomingNotification();
                }}
              >
                <span className="notification-toast-icon" aria-hidden="true">
                  <Icon name="bell" size={16} />
                </span>
                <span className="notification-toast-copy">
                  <strong>{incomingNotification.title}</strong>
                  <small>{incomingNotification.body || 'Open the console for details.'}</small>
                </span>
              </button>
              <button
                type="button"
                className="notification-toast-close"
                aria-label="Dismiss notification"
                onClick={dismissIncomingNotification}
              >
                ×
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className="viewport-warning" role="alert">
        <div>
          <span className="brand-mark" aria-hidden="true">
            <img className="brand-logo" src={logoUrl} alt="" />
          </span>
          <h1>Open Gabfix on a larger screen</h1>
          <p>
            The operations console is built for a desktop window of at least 1024px so that
            bookings, money and dispatch stay readable.
          </p>
        </div>
      </div>
    </>
  );
}
