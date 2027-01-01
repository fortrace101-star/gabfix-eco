import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  CalendarDays,
  CalendarX2,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  MapPin,
  Navigation,
  Repeat,
  Star,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AppState,
  type GestureResponderEvent,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ServerQuoteRequest } from '@/lib/api/quotes';

import { QuoteRequestCard } from '@/components/booking/quote-request-card';
import { ServerQuoteCard } from '@/components/booking/server-quote-card';
import { SegmentedControl } from '@/components/booking/segmented-control';
import { slotLabel } from '@/components/booking/slot-chips';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusChip, type StatusChipTone } from '@/components/ui/status-chip';
import { cleanerById } from '@/config/cleaners';
import { hasApiBaseUrl } from '@/lib/config';
import { frequencyLabel, isRecurringFrequency } from '@/lib/plans';
import { buildRebookDraft } from '@/lib/rebook';
import { startRebookDraft } from '@/store/booking';
import {
  type BookingStatus,
  type SavedBooking,
  expireUnpaidBookings,
  hasBookingUpdate,
  hydrateBookings,
  syncBookingsFromServer,
  useBookings,
  useBookingsHydrated,
} from '@/store/bookings';
import {
  type QuoteRequest,
  hydrateQuotes,
  syncQuoteRequests,
  useQuoteRequests,
  useQuotesHydrated,
  useServerQuoteRequests,
} from '@/store/quotes';
import { useReviews } from '@/store/reviews';
import { colors, font, radius, shadow, space, text } from '@/theme';
import { ugx } from '@/utils/format';

const TABS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'requests', label: 'Requests' },
] as const;

type BookingsTab = (typeof TABS)[number]['value'];

const statusChip: Record<BookingStatus, { label: string; tone: StatusChipTone }> = {
  upcoming: { label: 'Confirmed', tone: 'success' },
  completed: { label: 'Completed', tone: 'info' },
  cancelled: { label: 'Cancelled', tone: 'error' },
};

const parseISODate = (iso: string): Date => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const whenLabel = (booking: SavedBooking): string => {
  if (!booking.dateISO) return 'Time to confirm';
  const date = parseISODate(booking.dateISO).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return booking.startTime ? `${date} · ${slotLabel(booking.startTime)}` : date;
};

const whereLabel = (booking: SavedBooking): string =>
  [booking.area, booking.street].filter(Boolean).join(' · ') || 'Address to confirm';

function BookingCard({ booking, updated }: { booking: SavedBooking; updated: boolean }) {
  const reviews = useReviews();
  const needsRating =
    booking.status === 'completed' &&
    !booking.ratingSkippedAtISO &&
    !reviews.some((review) => review.bookingId === booking.id);
  const frequency = booking.rebook?.details.frequency;
  const recurringFrequency = isRecurringFrequency(frequency) ? frequency : undefined;
  const open = () => router.push(`/booking/${booking.id}` as never);
  const bookAgain = (event: GestureResponderEvent) => {
    event.stopPropagation();
    startRebookDraft(buildRebookDraft(booking));
    router.push({ pathname: '/book/[slug]/schedule', params: { slug: booking.serviceSlug } });
  };
  const track = (event: GestureResponderEvent) => {
    event.stopPropagation();
    router.push(`/booking/${booking.id}/track` as never);
  };
  const rate = (event: GestureResponderEvent) => {
    event.stopPropagation();
    router.push(`/booking/${booking.id}/rate` as never);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open booking ${booking.id}${updated ? ', has updates' : ''}`}
      onPress={open}
      style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.cardTitleWrap}>
          <Text style={styles.cardTitle} maxFontSizeMultiplier={1.3} numberOfLines={1}>
            {booking.serviceName}
          </Text>
          <Text style={styles.cardId} maxFontSizeMultiplier={1.2}>
            {booking.id}
          </Text>
          {recurringFrequency ? (
            <View style={styles.recurringRow}>
              <Repeat size={12} color={colors.green700} strokeWidth={2} />
              <Text style={styles.recurringText} maxFontSizeMultiplier={1.2}>
                Recurring plan · {frequencyLabel(recurringFrequency)} · billed per visit
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.statusWrap}>
          <StatusChip
            label={statusChip[booking.status].label}
            tone={statusChip[booking.status].tone}
          />
          {updated ? <View style={styles.cardBeacon} /> : null}
        </View>
      </View>

      <View style={styles.metaRow}>
        <CalendarDays size={16} color={colors.textMuted} strokeWidth={2} />
        <Text style={styles.metaText} maxFontSizeMultiplier={1.2} numberOfLines={1}>
          {whenLabel(booking)}
        </Text>
      </View>
      <View style={styles.metaRow}>
        <MapPin size={16} color={colors.textMuted} strokeWidth={2} />
        <Text style={styles.metaText} maxFontSizeMultiplier={1.2} numberOfLines={1}>
          {whereLabel(booking)}
        </Text>
      </View>
      {booking.cleanerName ? (
        <View style={styles.assigneeRow}>
          <Avatar
            uri={
              cleanerById(booking.cleanerId)?.photoUri ??
              booking.technicians?.find((member) => member.id === booking.cleanerId)?.photoUrl ??
              booking.technicians?.[0]?.photoUrl
            }
            name={booking.cleanerName}
            size={26}
          />
          <Text style={styles.assigneeText} maxFontSizeMultiplier={1.2} numberOfLines={1}>
            {booking.cleanerName} · assigned
          </Text>
        </View>
      ) : null}

      <View style={styles.cardFooter}>
        <View>
          <Text style={styles.amountLabel} maxFontSizeMultiplier={1.2}>
            {booking.balance > 0 ? 'Balance due' : 'Total paid'}
          </Text>
          <Text style={styles.amountValue} maxFontSizeMultiplier={1.3}>
            {booking.quoteRequestedAtISO ? 'Quote' : ugx(booking.balance > 0 ? booking.balance : booking.total)}
          </Text>
        </View>
        <View style={styles.cardActions}>
          {needsRating ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Rate booking ${booking.id}`}
              hitSlop={8}
              onPress={rate}
              style={styles.rateButton}>
              <Star size={14} color={colors.surface} strokeWidth={2.2} />
              <Text style={styles.rateText} maxFontSizeMultiplier={1.2}>
                Rate
              </Text>
            </Pressable>
          ) : null}
          {booking.status === 'upcoming' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Track booking ${booking.id}`}
              hitSlop={8}
              onPress={track}
              style={styles.trackButton}>
              <Navigation size={14} color={colors.surface} strokeWidth={2.2} />
              <Text style={styles.trackText} maxFontSizeMultiplier={1.2}>
                Track
              </Text>
            </Pressable>
          ) : null}
          {booking.status !== 'upcoming' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Book ${booking.serviceName} again`}
              hitSlop={8}
              onPress={bookAgain}
              style={styles.rebookButton}>
              <Repeat size={16} color={colors.green700} strokeWidth={2} />
              <Text style={styles.rebookText} maxFontSizeMultiplier={1.2}>
                Book again
              </Text>
            </Pressable>
          ) : null}
          <View style={styles.detailsLink}>
            <Text style={styles.detailsText} maxFontSizeMultiplier={1.2}>
              Details
            </Text>
            <ChevronRight size={18} color={colors.green700} strokeWidth={2} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

function RequestsEmpty() {
  return (
    <EmptyState
      icon={ClipboardList}
      title="No quote requests yet"
      body="Tell us about office, school or specialised work and we'll send a fixed price before you book."
      actionLabel="Request a quote"
      onAction={() =>
        router.push({ pathname: '/quote/[slug]', params: { slug: 'custom' } } as never)
      }
    />
  );
}

function BookingsEmpty({ tab }: { tab: BookingStatus }) {
  if (tab === 'upcoming') {
    return (
      <EmptyState
        icon={CalendarDays}
        title="No upcoming bookings"
        body="When you book a service, it will appear here so you can track and manage it."
        actionLabel="Browse services"
        onAction={() => router.push('/(tabs)/services')}
      />
    );
  }

  return (
    <EmptyState
      icon={tab === 'completed' ? CheckCircle2 : CalendarX2}
      title={tab === 'completed' ? 'No completed bookings yet' : 'No cancelled bookings'}
      body={
        tab === 'completed'
          ? 'Bookings you finish will show up here.'
          : 'Bookings you cancel will show up here.'
      }
    />
  );
}

function BookingsSkeleton() {
  return (
    <View style={styles.skeletonList} accessibilityLabel="Loading bookings">
      {Array.from({ length: 3 }, (_, index) => (
        <View key={index} style={styles.skeletonCard}>
          <View style={styles.skeletonTop}>
            <Skeleton style={styles.skeletonTitle} />
            <Skeleton style={styles.skeletonChip} />
          </View>
          <Skeleton style={styles.skeletonMeta} />
          <Skeleton style={styles.skeletonMetaShort} />
          <Skeleton style={styles.skeletonFooter} />
        </View>
      ))}
    </View>
  );
}

/** P15a Bookings list: Upcoming / Completed / Cancelled (local records). */
export default function BookingsScreen() {
  const bookings = useBookings();
  const hydrated = useBookingsHydrated();
  const requests = useQuoteRequests();
  const requestsHydrated = useQuotesHydrated();
  const serverRequests = useServerQuoteRequests();
  // Home's "All bookings" link and the booking confirmation open a segment via
  // `?tab=...`; `ts` makes a repeat visit to the same segment apply again.
  const params = useLocalSearchParams<{ tab?: string; ts?: string }>();
  const requestedTab = TABS.find((item) => item.value === params.tab)?.value;
  const [pickedTab, setPickedTab] = useState<BookingsTab | null>(null);
  const tab = pickedTab ?? requestedTab ?? 'upcoming';
  const setTab = setPickedTab;

  useEffect(() => {
    if (requestedTab) setPickedTab(requestedTab);
  }, [requestedTab, params.ts]);
  const [refreshing, setRefreshing] = useState(false);

  // P13: release any unpaid hold that has passed its 30-minute window.
  useEffect(() => {
    expireUnpaidBookings();
  }, []);

  // Quote requests live on the server.
  useEffect(() => {
    void syncQuoteRequests();
  }, []);

  // Dispatch's assignments, and the cleaner's "Complete job" in the ERP, land on the
  // server, so re-pull every time this tab comes back into view.
  useFocusEffect(
    useCallback(() => {
      void syncQuoteRequests();
      void syncBookingsFromServer();
    }, []),
  );

  // A server-side change can land while this tab is open (or while the app is in
  // the background), so re-pull on foreground and on a short timer, mirroring the
  // booking detail screen.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next: string) => {
      if (next === 'active') {
        void syncQuoteRequests();
        void syncBookingsFromServer();
      }
    });
    return () => subscription.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!hasApiBaseUrl) return undefined;
      const timer = setInterval(() => void syncBookingsFromServer(), 30_000);
      return () => clearInterval(timer);
    }, []),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        hydrateBookings(),
        hydrateQuotes(),
        syncQuoteRequests(),
        syncBookingsFromServer(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const refreshControl = (
    <RefreshControl
      colors={[colors.green500]}
      onRefresh={onRefresh}
      refreshing={refreshing}
      tintColor={colors.green500}
    />
  );

  const filtered = useMemo(
    () =>
      tab === 'requests'
        ? []
        : bookings
            .filter((booking) => booking.status === tab)
            .slice()
            .sort((a, b) => {
              // Newest booking first, by the time it was made.
              const timeDiff =
                new Date(b.createdAtISO).getTime() - new Date(a.createdAtISO).getTime();
              if (timeDiff !== 0) return timeDiff;
              // Tie-break by status, so the list stays stable and grouped.
              return a.status < b.status ? -1 : a.status > b.status ? 1 : 0;
            }),
    [bookings, tab],
  );

  // A beacon per stage the customer has not caught up with, and on each card.
  const updatedIds = useMemo(
    () => new Set(bookings.filter(hasBookingUpdate).map((booking) => booking.id)),
    [bookings],
  );
  const stageBeacons = useMemo(
    () => ({
      upcoming: bookings.some((booking) => booking.status === 'upcoming' && hasBookingUpdate(booking)),
      completed: bookings.some(
        (booking) => booking.status === 'completed' && hasBookingUpdate(booking),
      ),
      cancelled: bookings.some(
        (booking) => booking.status === 'cancelled' && hasBookingUpdate(booking),
      ),
      requests: false,
    }),
    [bookings],
  );

  // One Requests section: the desk's quote requests and any legacy device copy, newest
  // first, so a quote request for a service reads exactly like a custom inquiry.
  const requestItems = useMemo(() => {
    const server = serverRequests
      .filter((quote) => quote.status !== 'accepted')
      .map((quote) => ({
        key: `server-${quote.quoteId}`,
        createdAtISO: quote.createdAtISO,
        quote,
        request: null as QuoteRequest | null,
      }));
    const local = requests.map((request) => ({
      key: `local-${request.id}`,
      createdAtISO: request.createdAtISO,
      quote: null as ServerQuoteRequest | null,
      request,
    }));
    return [...server, ...local].sort((a, b) =>
      a.createdAtISO < b.createdAtISO ? 1 : a.createdAtISO > b.createdAtISO ? -1 : 0,
    );
  }, [requests, serverRequests]);

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title} maxFontSizeMultiplier={1.3}>
          Bookings
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open recurring plans"
          hitSlop={8}
          onPress={() => router.push('/booking/plans')}
          style={styles.plansLink}>
          <Repeat size={16} color={colors.green700} strokeWidth={2} />
          <Text style={styles.plansLinkText} maxFontSizeMultiplier={1.2}>
            Plans
          </Text>
        </Pressable>
      </View>
      <View style={styles.tabsWrap}>
        <SegmentedControl
          options={TABS}
          value={tab}
          onChange={setTab}
          activeLabelColor={colors.green700}
          beacons={stageBeacons}
        />
      </View>
      {tab === 'requests' ? (
        <FlatList
          data={requestsHydrated ? requestItems : []}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) =>
            item.quote ? (
              <ServerQuoteCard quote={item.quote} />
            ) : item.request ? (
              <QuoteRequestCard request={item.request} />
            ) : null
          }
          contentContainerStyle={[
            styles.listContent,
            requestItems.length === 0 && styles.listEmpty,
          ]}
          refreshControl={refreshControl}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            requestsHydrated ? <RequestsEmpty /> : <BookingsSkeleton />
          }
        />
      ) : (
        <FlatList
          data={hydrated ? filtered : []}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <BookingCard booking={item} updated={updatedIds.has(item.id)} />
          )}
          contentContainerStyle={[styles.listContent, filtered.length === 0 && styles.listEmpty]}
          refreshControl={refreshControl}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={hydrated ? <BookingsEmpty tab={tab} /> : <BookingsSkeleton />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    paddingHorizontal: space[4],
    paddingTop: space[2],
    paddingBottom: space[3],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { ...text.h2, color: colors.text },
  plansLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  plansLinkText: { ...text.bodyM, color: colors.green700, fontFamily: font.bodySemi },
  recurringRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  recurringText: { ...text.caption, color: colors.green700, flex: 1 },
  tabsWrap: { paddingHorizontal: space[4], marginBottom: space[3] },
  listContent: { paddingHorizontal: space[4], paddingBottom: 140, gap: space[3] },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space[4],
    gap: space[2],
    ...shadow.card,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space[2] },
  cardTitleWrap: { flex: 1, gap: 2 },
  cardTitle: { ...text.h3, color: colors.text },
  cardId: { ...text.caption, color: colors.textMuted },
  statusWrap: { position: 'relative' },
  cardBeacon: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.yellow500,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { ...text.bodyM, color: colors.textMuted, flex: 1 },
  assigneeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  assigneeText: { ...text.caption, color: colors.text, flex: 1 },
  cardFooter: {
    marginTop: space[1],
    paddingTop: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountLabel: { ...text.caption, color: colors.textMuted },
  amountValue: { ...text.h3, color: colors.text },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  trackButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.green500,
    paddingHorizontal: 10,
  },
  trackText: {
    ...text.caption,
    fontSize: 12,
    color: colors.surface,
    fontFamily: font.bodySemi,
  },
  rateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.green700,
    paddingHorizontal: 10,
  },
  rateText: {
    ...text.caption,
    fontSize: 12,
    color: colors.surface,
    fontFamily: font.bodySemi,
  },
  rebookButton: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rebookText: { ...text.caption, color: colors.green700, fontFamily: font.bodySemi },
  detailsLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  detailsText: { ...text.bodyM, color: colors.green700, fontFamily: font.bodySemi },
  skeletonList: { gap: space[3] },
  skeletonCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space[4], gap: space[3] },
  skeletonTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skeletonTitle: { width: '46%', height: 20, borderRadius: radius.input },
  skeletonChip: { width: 72, height: 24, borderRadius: radius.pill },
  skeletonMeta: { width: '76%', height: 16, borderRadius: radius.input },
  skeletonMetaShort: { width: '58%', height: 16, borderRadius: radius.input },
  skeletonFooter: { width: '100%', height: 48, borderRadius: radius.input, marginTop: space[1] },
});
